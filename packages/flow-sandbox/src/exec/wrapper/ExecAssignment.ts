import { type ModelTool, requireModelTool } from '#runtime/ModelTool';
import type { RunMounts } from '#workspace/RunMounts';
import { SandboxError } from '#common/SandboxError';
import type { SandboxLog } from '#common/SandboxLog';
import { AssignmentFields } from '#harness/protocol/AssignmentFields';
import { type JsonObject, isJsonObject } from '#harness/protocol/HarnessMessages';
import type { ExecStepType } from './ExecSandboxPreparer';
import { UNC, WINDOWS_ABSOLUTE, flavorOf } from '../translation/HostPaths';

export interface PreparedAssignment {
	assignmentId: string;
	stepId: string;
	executionId: string;
	stepType: ExecStepType;
	/** The model CLI of a model step (`provider`, claude by default); undefined for a script. */
	tool: ModelTool | undefined;
	/** The step as the engine will run it, with the wrapper's environment merged in. Paths stay HOST paths. */
	stepConfig: JsonObject;
	executionContext: JsonObject;
	/** Environment variable names the step declares: its `env` (wrapper values merged in) and its `secrets`. */
	declaredEnvironmentNames: ReadonlySet<string>;
}

/**
 * Daemon to engine, in the exec variant. Unlike the relay variant nothing is translated here: the engine runs on the
 * HOST, so it keeps host paths and writes outputs and `.meta` files itself; only the processes it spawns move into the
 * VM, and the launcher translates their paths. What this does:
 * - requires the fields the engine needs and refuses a step type a sandbox cannot run (`user_intervention` needs a
 *   person, `subflow` is not supported);
 * - requires `workspaceDir` and `outputsDir` to lie inside the run's two mounts (links rejected): a path the VM cannot
 *   see would make every process of the step fail later with a less clear message;
 * - replaces `cwd` by the workspace when it is outside the mounts (it is normally the user's project directory, which is
 *   not mounted) and logs it; a Windows absolute `workingDir` / `flowWorkingDir` must be inside the mounts;
 * - merges the wrapper's environment into the step `env` (it wins; a differing flow value is reported);
 * - reports Windows-looking paths in `env` values and script text as warnings (never rewritten).
 */
export class ExecAssignment {
	constructor(
		private readonly options: {
			mounts: RunMounts;
			injectedEnv: (stepType: ExecStepType, tool: ModelTool | undefined) => Readonly<Record<string, string>>;
			log: SandboxLog;
			/** The host's platform (default: this one): which paths count as absolute. Tests pass `win32` and `linux` on any host. */
			platform?: NodeJS.Platform;
		}
	) {}

	/** The model CLI a step runs: its `provider` (claude when absent) for a model step, undefined for any other step. */
	static toolOf(stepConfig: JsonObject): ModelTool | undefined {
		if (stepConfig['type'] !== 'model') {
			return undefined;
		}
		const provider = stepConfig['provider'];
		return requireModelTool(provider === undefined ? 'claude' : String(provider));
	}

	/** {@link toolOf} plus the refusal of what a codex or opencode step cannot do in a sandbox. Throws before anything exists, so the wrapper calls it first. */
	static checkedToolOf(stepConfig: JsonObject, stepId: string): ModelTool | undefined {
		const tool = ExecAssignment.toolOf(stepConfig);
		ExecAssignment.refuseHostTools(stepConfig, stepId);
		ExecAssignment.refuseWhatTheToolCannotDo(stepConfig, stepId, tool);
		return tool;
	}

	/**
	 * Host tools run on the host worker and are not offered in the sandbox in this version. The daemon does not route such a step
	 * here (this worker does not declare `host-tools`); this is the second line, so a step that arrives anyway never runs without its tools.
	 */
	private static refuseHostTools(stepConfig: JsonObject, stepId: string): void {
		const value = stepConfig['hostTools'];
		if (value === undefined || (Array.isArray(value) && value.length === 0)) {
			return;
		}
		throw new SandboxError(
			'invalid-argument',
			`Step "${stepId}" declares hostTools, but hostTools are not available in the sandbox in this version (they run on the host, and a sandbox worker does not offer them). Remove hostTools from the step, or run it on a worker without the "sandbox" label.`
		);
	}

	prepare(raw: JsonObject): PreparedAssignment {
		const { assignmentId, stepId, stepConfig, executionContext } = AssignmentFields.parse(raw, {
			notAssign: 'ExecAssignment can only prepare an "assign" message.',
			cannotPlace: 'the step cannot be placed in the sandbox.',
		});
		const stepType = AssignmentFields.requireStepType(stepConfig, stepId);
		const tool = ExecAssignment.checkedToolOf(stepConfig, stepId);
		const { mounts, log } = this.options;
		mounts.toSandboxPath(String(executionContext['workspaceDir']), 'workspaceDir');
		mounts.toSandboxPath(String(executionContext['outputsDir']), 'outputsDir');

		const context: JsonObject = { ...executionContext };
		const cwd = executionContext['cwd'];
		if (typeof cwd === 'string' && !AssignmentFields.isInsideMounts(mounts, cwd)) {
			context['cwd'] = executionContext['workspaceDir'];
			log.info(
				`context.cwd "${cwd}" is outside the sandbox mounts; the step sees the workspace "${String(executionContext['workspaceDir'])}" instead (the project directory is not mounted).`
			);
		}
		if (typeof executionContext['flowWorkingDir'] === 'string') {
			this.requireMounted(executionContext['flowWorkingDir'], 'flowWorkingDir');
		}
		const step: JsonObject = {
			...stepConfig,
			env: AssignmentFields.mergeEnv(stepConfig, this.options.injectedEnv(stepType, tool), log),
		};
		if (typeof stepConfig['workingDir'] === 'string') {
			this.requireMounted(stepConfig['workingDir'], 'workingDir');
		}
		AssignmentFields.warnAboutWindowsPaths(mounts, stepConfig, stepId, log);
		return {
			assignmentId,
			stepId,
			executionId: String(executionContext['executionId']),
			stepType,
			tool,
			stepConfig: step,
			executionContext: context,
			declaredEnvironmentNames: this.declaredNames(step),
		};
	}

	/**
	 * A codex or opencode step in the sandbox is a plain prompt, with one exception: a codex step may carry deny hooks that act before a tool call.
	 * MCP servers name host programs and host paths, which the VM does not have: refused, not half-supported. So are the tool hooks of opencode.
	 * For codex the engine writes the hook as a script in the host temp directory (`codex-run-<uuid>/hook.cjs`) and names it in a
	 * `-c hooks.PreToolUse=...` argument; VmFileStager copies the script into the VM and StepCommandTranslator rewrites the path.
	 * Only what that script does without the host is accepted: a deny rule before the call (a log rule writes a host file, an after rule needs
	 * the PostToolUse event). Any other shape is refused, never ignored.
	 */
	private static refuseWhatTheToolCannotDo(
		stepConfig: JsonObject,
		stepId: string,
		tool: ModelTool | undefined
	): void {
		if (tool === undefined || tool === 'claude') {
			return;
		}
		const servers = stepConfig['mcpServers'];
		if (Array.isArray(servers) && servers.length > 0) {
			throw new SandboxError(
				'invalid-argument',
				`Step "${stepId}" is a ${tool} step with "mcpServers": in a sandbox a ${tool} step is a plain prompt, because an MCP server names a host program and host paths that the VM does not have. Remove it, or run the step on a worker without the "sandbox" label.`
			);
		}
		const hooks = stepConfig['toolHooks'];
		if (!Array.isArray(hooks) || hooks.length === 0) {
			return;
		}
		if (tool !== 'codex') {
			throw new SandboxError(
				'invalid-argument',
				`Step "${stepId}" is a ${tool} step with "toolHooks": in a sandbox only a codex step may carry tool hooks (deny hooks before a tool call); a ${tool} hook is a script the engine writes on the host that the VM does not have. Remove it, or run the step on a worker without the "sandbox" label.`
			);
		}
		if (!hooks.every(ExecAssignment.isDenyBeforeHook)) {
			throw new SandboxError(
				'invalid-argument',
				`Step "${stepId}" is a codex step with a "toolHooks" entry the sandbox cannot run: only deny hooks that act before a tool call are supported on codex steps in a sandbox; remove the log/after hook or run the step on a worker without the "sandbox" label.`
			);
		}
	}

	/** The one hook shape the engine turns into a self-contained codex script: `{ timing: 'before', action: { type: 'deny', reason } }` (ToolHook in flow-engine). */
	private static isDenyBeforeHook(hook: unknown): boolean {
		if (!isJsonObject(hook) || hook['timing'] !== 'before') {
			return false;
		}
		const action = hook['action'];
		return isJsonObject(action) && action['type'] === 'deny' && typeof action['reason'] === 'string';
	}

	private declaredNames(step: JsonObject): ReadonlySet<string> {
		const names = new Set(isJsonObject(step['env']) ? Object.keys(step['env']) : []);
		if (Array.isArray(step['secrets'])) {
			for (const secret of step['secrets'])
				if (typeof secret === 'string') {
					names.add(secret);
				}
		}
		return names;
	}

	/** An absolute path (in the syntax of the host, or Windows-looking on any host) must lie inside the mounts; a relative one is resolved against the workspace by the engine. */
	private requireMounted(value: string, label: string): void {
		const posixAbsolute = flavorOf(this.options.platform ?? process.platform) === 'posix' && value.startsWith('/');
		if (posixAbsolute || WINDOWS_ABSOLUTE.test(value) || UNC.test(value)) {
			this.options.mounts.toSandboxPath(value, label);
		}
	}
}
