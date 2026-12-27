/**
 * OpenCodeModelProvider -- implements ModelProvider for the OpenCode CLI.
 *
 * Invocation: opencode run [message] --format json [--auto] [-m model]
 * MCP config: OPENCODE_CONFIG_CONTENT (inline JSON <=1MB) or OPENCODE_CONFIG (temp file >1MB)
 * Multi-config: OPENCODE_CONFIG env var can specify multiple config files (comma or colon-separated)
 *               that will be merged before being passed to opencode. Example:
 *               OPENCODE_CONFIG="~/.config/opencode/config_claude.json:~/.config/opencode/config_codex.json"
 * Auto config selection: when a step doesn't set its own OPENCODE_CONFIG, and the resolved model
 *               is an Anthropic or OpenAI family model, OPENCODE_CONFIG_ANTHROPIC / _OPENAI (if
 *               set in the environment) is picked automatically -- see autoSelectOpenCodeConfig.
 *               Falling back further still, if neither env var is set, the conventional default
 *               file for that model family (~/.config/opencode/config_claude.json or
 *               config_codex.json -- see defaultOpenCodeConfigPath) is used when it exists on
 *               disk, so a flow author never has to know this mechanism exists at all.
 * Env isolation: only options.env is forwarded; process.env is never inherited.
 * Bash tool shell: on win32 SHELL is set to the discovered Git Bash (see OpenCodeWindowsShell.ts).
 * Prompt limit: 32KB -- throws PromptTooLargeError if exceeded.
 * XDG isolation: each subprocess gets a unique XDG_CONFIG_HOME so it never reads ~/.config/opencode/.
 */
import type { ChildProcess } from 'node:child_process';
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { normalizeError } from 'shared-common/utils/getErrorMessage';
import { hostHomeDirectory } from 'shared-common/utils/HostHomeDirectory';
import { isRecord } from 'shared-common/utils/isRecord';

import { DefaultProcessLauncher } from './DefaultProcessLauncher';
import { isAnthropicModel, isOpenAiModel } from './ModelAliases';
import type {
	LaunchOptions,
	McpServer,
	ModelBackgroundResult,
	ModelInteractiveResult,
	ModelProvider,
} from './ModelProvider';
import { PromptTooLargeError, validateLaunchOptions } from './ModelProvider';
import { type ResolvedOpenCodeCommand, resolveOpenCodeCommand } from './OpenCodeBinaryResolver';
import { OpenCodeFlagProbe, type RequiredFlag } from './OpenCodeFlagProbe';
import { OpenCodeHookTranslator } from './OpenCodeHookTranslator';
import type { OpenCodePermissionOverrides } from './OpenCodePermissions';
import {
	OPENCODE_SHELL_NOT_FOUND_ADVICE,
	type OpenCodeShellProbe,
	defaultOpenCodeShellProbe,
	resolveOpenCodeShell,
} from './OpenCodeWindowsShell';
import type { ProcessLauncher } from './ProcessLauncher';
import type { StreamJsonEvent } from './StreamJsonParser';
import { buildOpenCodeToolsConfig } from './ToolAccess';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const MAX_PROMPT_BYTES = 32 * 1024; // 32KB
const DEFAULT_MAX_INLINE_CONFIG_BYTES = 1024 * 1024; // 1MB

// ---------------------------------------------------------------------------
// Runtime type guards for untyped JSON boundaries
// ---------------------------------------------------------------------------

/**
 * Splits an OPENCODE_CONFIG value into config file paths.
 *
 * Comma and semicolon always separate. A colon separates only when it is not a Windows drive
 * letter: a drive-qualified path was split at its colon into a bare drive letter and a rooted
 * path, neither of which exists, so the config was dropped with nothing but a console warning --
 * and the models it declared came back from opencode as an unexplained server error.
 */
/**
 * Makes an MSYS-style path readable by Node on Windows.
 *
 * Git Bash hands out `/c/Users/...`, which every shell on this machine understands and Node does
 * not. A flow author copying a path from their terminal therefore produced a config the provider
 * could not open -- and the only sign was a console warning nobody reads.
 */
export function toNodeReadablePath(candidate: string): string {
	if (process.platform !== 'win32') {
		return candidate;
	}
	const msys = /^\/([A-Za-z])\/(.*)$/.exec(candidate);
	return msys ? `${msys[1]!.toUpperCase()}:/${msys[2]!}` : candidate;
}

export function splitConfigPaths(value: string): string[] {
	return value
		.split(/[,;]|(?<![A-Za-z]):/)
		.map(path => path.trim())
		.filter(Boolean);
}

/**
 * Conventional path for the per-model-family OpenCode config that autoSelectOpenCodeConfig falls
 * back to when no explicit env var is set. Uses the host home directory helper rather than a hardcoded path so this
 * works the same on Windows and POSIX -- same convention documented in this file's header
 * (OPENCODE_CONFIG example).
 */
export function defaultOpenCodeConfigPath(kind: 'anthropic' | 'openai'): string {
	return path.join(
		hostHomeDirectory(),
		'.config',
		'opencode',
		kind === 'anthropic' ? 'config_claude.json' : 'config_codex.json'
	);
}

/**
 * Picks OPENCODE_CONFIG automatically from the resolved model's family, when the step didn't
 * already set one. Each AWS account/profile here only whitelists one model family (verified
 * live: an Anthropic-profile config 404s on an OpenAI-on-Bedrock id and vice versa), so a step
 * switching from `model: sonnet` to `model: terra` would otherwise silently keep hitting the
 * wrong profile until someone notices the model never changed.
 *
 * Resolution order, so a flow author never has to know this exists:
 *  1. `existingConfigEnv` -- the step's own explicit OPENCODE_CONFIG. Never overridden.
 *  2. OPENCODE_CONFIG_ANTHROPIC / _OPENAI -- an explicit override naming a non-default path.
 *  3. defaultOpenCodeConfigPath() for the model's family -- used only when that file actually
 *     exists on disk (fs.existsSync). A missing file falls through to undefined rather than
 *     pointing opencode at a path that doesn't exist, which would just trade one unexplained
 *     failure for another.
 */
export function autoSelectOpenCodeConfig(
	model: string | undefined,
	existingConfigEnv: string | undefined,
	env: NodeJS.ProcessEnv = process.env
): string | undefined {
	if (existingConfigEnv || !model) {
		return undefined;
	}

	if (isOpenAiModel(model)) {
		if (env['OPENCODE_CONFIG_OPENAI']) {
			return env['OPENCODE_CONFIG_OPENAI'];
		}
		const defaultPath = defaultOpenCodeConfigPath('openai');
		if (fs.existsSync(defaultPath)) {
			return defaultPath;
		}
		console.log(
			`[OpenCodeModelProvider] no OPENCODE_CONFIG_OPENAI set and default path '${defaultPath}' not found -- opencode will use its own default catalogue`
		);
		return undefined;
	}
	if (isAnthropicModel(model)) {
		if (env['OPENCODE_CONFIG_ANTHROPIC']) {
			return env['OPENCODE_CONFIG_ANTHROPIC'];
		}
		const defaultPath = defaultOpenCodeConfigPath('anthropic');
		if (fs.existsSync(defaultPath)) {
			return defaultPath;
		}
		console.log(
			`[OpenCodeModelProvider] no OPENCODE_CONFIG_ANTHROPIC set and default path '${defaultPath}' not found -- opencode will use its own default catalogue`
		);
		return undefined;
	}
	return undefined;
}

// ---------------------------------------------------------------------------
// MCP config builder
// ---------------------------------------------------------------------------

/**
 * Build OpenCode MCP config JSON from McpServer[].
 * OpenCode format: { mcp: { <name>: { type: "local", command: [...], environment?: {...}, cwd?: "...", enabled: true } } }
 * Verified against OpenCode v1.18.18 config schema.
 *
 * Windows path fix: all command elements and cwd use forward slashes.
 * Backslash paths cause silent `server status=failed` on Windows.
 */
function buildOpenCodeConfig(
	servers: McpServer[],
	pluginPath?: string,
	tools?: readonly import('./ToolAccess').ToolName[],
	permission?: OpenCodePermissionOverrides
): Record<string, unknown> {
	const mcp: Record<string, unknown> = {};
	for (const s of servers) {
		const entry: Record<string, unknown> = {
			type: 'local',
			// Convert backslashes to forward slashes -- backslash paths cause silent server failures on Windows
			command: s.command.map(cmd => cmd.replace(/\\/g, '/')),
			enabled: s.enabled ?? true,
		};
		if (s.env && Object.keys(s.env).length > 0) {
			entry['environment'] = s.env;
		}
		if (s.cwd) {
			entry['cwd'] = s.cwd.replace(/\\/g, '/');
		}
		mcp[s.name] = entry;
	}
	const config: Record<string, unknown> = { mcp };
	if (pluginPath) {
		// Use forward slashes for cross-platform compatibility
		config['plugin'] = [pluginPath.replace(/\\/g, '/')];
	}
	if (permission !== undefined && Object.keys(permission).length > 0) {
		// Mirrors opencode's own permission config block verbatim -- see OpenCodePermissions.ts
		// for why this is step-scoped rather than a project-wide .flow/opencode.json edit.
		config['permission'] = permission;
	}
	if (tools !== undefined) {
		config['tools'] = buildOpenCodeToolsConfig(tools);
	}
	return config;
}

// ---------------------------------------------------------------------------
// Plugin hook content generator
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Spawn params builder
// ---------------------------------------------------------------------------

interface SpawnParams {
	command: string;
	args: string[];
	env: Record<string, string>;
	tempFile?: string;
	shell: boolean;
}

function buildSpawnParams(
	options: LaunchOptions,
	interactive: boolean,
	commandParts: string[],
	needsShell: boolean,
	maxInlineConfigBytes: number,
	pluginPath?: string,
	shellProbe: OpenCodeShellProbe = defaultOpenCodeShellProbe
): SpawnParams {
	const command = commandParts[0]!;
	// commandParts[1..] are prefix args (e.g. ['node', '/path/mock.mjs'] -> command='node', prefix=['mock.mjs'])
	const args: string[] = [...commandParts.slice(1), 'run'];

	// OpenCode always requires the prompt as a positional arg to `opencode run`.
	// Unlike Claude (which supports truly prompt-less interactive TUI mode),
	// OpenCode run always needs a message -- even in interactive/streaming-to-terminal use.
	if (options.prompt) {
		args.push(options.prompt);
	}

	// Run against an already-running opencode server instead of starting a private one.
	//
	// This is what makes a step watchable: with a shared server, a human can
	// `opencode attach <url> -c` from their own terminal, see the session as it happens and send
	// messages into it. Read from the step's env rather than a new step field so a flow can set
	// it per step, or globally, with nothing else to plumb.
	const attachUrl = options.env?.['OPENCODE_ATTACH_URL'];
	if (attachUrl !== undefined) {
		if (attachUrl.trim() === '') {
			throw new Error(
				'OPENCODE_ATTACH_URL is set but empty. Give the URL of a running opencode server (e.g. http://127.0.0.1:4096), or remove the variable to let the step start its own.'
			);
		}
		args.push('--attach', attachUrl.trim());
	}

	// --format json (always required)
	args.push('--format', 'json');

	// --auto enables auto-approval of permissions (requires explicit opt-in, default: false)
	if (options.skipPermissions === true) {
		args.push('--auto');
	}

	// -m provider/model
	if (options.model) {
		args.push('-m', options.model);
	}

	// OpenCode calls this `--session`; `--resume` is Claude's name for it. Sending Claude's
	// flag made OpenCode print its help and exit 1, so a session-continuing step failed before
	// the model was reached. Verified against opencode 1.18.30: `opencode run --help` lists
	// `-s, --session <id>` and no `--resume`.
	if (options.resumeSessionId) {
		args.push('--session', options.resumeSessionId);
	}

	// Env isolation: forward infrastructure env vars required for any subprocess to function,
	// plus explicit options.env. Credentials (AWS_*, ANTHROPIC_*) are intentionally NOT
	// forwarded here -- OpenCode reads them from its own config file (~/.config/opencode/).
	const infraEnv: Record<string, string> = {};
	if (process.env['PATH']) {
		infraEnv['PATH'] = process.env['PATH']!;
	}
	if (process.env['HOME']) {
		infraEnv['HOME'] = process.env['HOME']!;
	}
	if (process.env['USERPROFILE']) {
		infraEnv['USERPROFILE'] = process.env['USERPROFILE']!;
	}
	if (process.env['SystemRoot']) {
		infraEnv['SystemRoot'] = process.env['SystemRoot']!;
	}
	// Without PATHEXT, resolving a bare non-.exe command (npm -> npm.ps1) inside the bash tool
	// leaves PowerShell's own $LASTEXITCODE uninitialized and pops a new console on Windows --
	// root-caused live, see .claude/kb/lessons-learned.md.
	if (process.env['PATHEXT']) {
		infraEnv['PATHEXT'] = process.env['PATHEXT']!;
	}
	const env: Record<string, string> = { ...infraEnv, ...(options.env ?? {}) };
	// opencode's bash tool defaults to PowerShell 5.1 on Windows (claude's is real bash). SHELL is
	// the only knob it honours first; the daemon's own SHELL is deliberately never forwarded.
	const shellDecision = resolveOpenCodeShell(options.env ?? {}, shellProbe);
	if (shellDecision.kind === 'set') {
		env['SHELL'] = shellDecision.shell;
	} else if (shellDecision.kind === 'not-found') {
		console.warn(`[OpenCodeModelProvider] ${OPENCODE_SHELL_NOT_FOUND_ADVICE}`);
	}
	// Consumed already: copyGlobalConfig merged those files into the isolated XDG config below.
	// Handing the variable to the CLI as well makes it re-read the paths itself, and any path form
	// it cannot resolve leaves it with no config -- which opencode reports as an unexplained
	// server error rather than "config not found", so the cause is invisible.
	delete env['OPENCODE_CONFIG'];

	// Serialize McpServers and/or plugin and/or tool restriction and/or permission overrides
	// into the OpenCode config
	let tempFile: string | undefined;
	const hasServers = options.mcpServers && options.mcpServers.length > 0;
	const hasPermission = options.permission !== undefined && Object.keys(options.permission).length > 0;
	if (hasServers || pluginPath || options.tools !== undefined || hasPermission) {
		const config = buildOpenCodeConfig(options.mcpServers ?? [], pluginPath, options.tools, options.permission);
		const json = JSON.stringify(config);
		const jsonBytes = Buffer.byteLength(json, 'utf8');

		if (jsonBytes > maxInlineConfigBytes) {
			// Write temp file; set OPENCODE_CONFIG env var
			tempFile = path.join(os.tmpdir(), `opencode-config-${crypto.randomUUID()}.json`);
			fs.writeFileSync(tempFile, json, { encoding: 'utf8' });
			try {
				fs.chmodSync(tempFile, 0o600);
			} catch {
				// best-effort; non-fatal on Windows
			}
			env['OPENCODE_CONFIG'] = tempFile;
		} else {
			// Inline; set OPENCODE_CONFIG_CONTENT env var (highest precedence)
			env['OPENCODE_CONFIG_CONTENT'] = json;
		}
	}

	return { command, args, env, tempFile, shell: needsShell };
}

/** Infrastructure variables only: the probe runs the binary's help, nothing step-specific. */
function probeEnv(): Record<string, string> {
	const env: Record<string, string> = {};
	for (const name of ['PATH', 'HOME', 'USERPROFILE', 'SystemRoot', 'PATHEXT']) {
		const value = process.env[name];
		if (value) {
			env[name] = value;
		}
	}
	return env;
}

// ---------------------------------------------------------------------------
// Provider
// ---------------------------------------------------------------------------

export interface OpenCodeModelProviderOptions {
	maxInlineConfigBytes?: number;
	/** Test seam: platform and Git Bash lookup for the Windows bash-tool SHELL. */
	shellProbe?: OpenCodeShellProbe;
	/** Every process this provider starts, ends or looks up goes through it. Default: the host implementation. */
	processLauncher?: ProcessLauncher;
}

export class OpenCodeModelProvider implements ModelProvider {
	/** Passes `resumeSessionId` to the CLI, so a sub-step failure can be delivered into the parent's session. */
	readonly supportsSessionResume = true;
	private currentProcess: ChildProcess | null = null;
	private readonly maxInlineConfigBytes: number;
	private readonly shellProbe: OpenCodeShellProbe;
	private readonly processLauncher: ProcessLauncher;
	private readonly flagProbe: OpenCodeFlagProbe;

	constructor(options: OpenCodeModelProviderOptions = {}) {
		this.maxInlineConfigBytes = options.maxInlineConfigBytes ?? DEFAULT_MAX_INLINE_CONFIG_BYTES;
		this.shellProbe = options.shellProbe ?? defaultOpenCodeShellProbe;
		this.processLauncher = options.processLauncher ?? new DefaultProcessLauncher();
		this.flagProbe = new OpenCodeFlagProbe(this.processLauncher);
	}

	/**
	 * Applies autoSelectOpenCodeConfig(), logging the choice so a model-vs-config mismatch is
	 * traceable. Checks the flow/step's own `env:` block first, then process.env -- a flow
	 * author setting OPENCODE_CONFIG_OPENAI/_ANTHROPIC in the flow YAML must not need it set in
	 * the OS environment too.
	 */
	private withAutoConfig(options: LaunchOptions): LaunchOptions {
		const lookupEnv = { ...process.env, ...(options.env ?? {}) };
		const picked = autoSelectOpenCodeConfig(options.model, options.env?.['OPENCODE_CONFIG'], lookupEnv);
		if (!picked) {
			return options;
		}
		console.log(`[OpenCodeModelProvider] auto-selected OPENCODE_CONFIG=${picked} for model '${options.model}'`);
		return { ...options, env: { ...(options.env ?? {}), OPENCODE_CONFIG: picked } };
	}

	public async launchInteractive(rawOptions: LaunchOptions): Promise<ModelInteractiveResult> {
		const options = this.withAutoConfig(rawOptions);
		validateLaunchOptions(options);

		const resolved = this.findOpenCodeCommand({ ...process.env, ...(options.env ?? {}) });
		// No await unless a probe is due: callers (and tests) may emit process events right after the call returns
		const probe = this.flagsToProbe(resolved, options);
		if (probe.length > 0) {
			await this.flagProbe.assertSupports(resolved, probe, probeEnv());
		}
		const { parts, needsShell } = resolved;

		// Each subprocess gets an isolated XDG_CONFIG_HOME so plugin state never leaks between runs.
		// We copy the global config.json so auth and model settings are preserved.
		const tempDir = path.join(os.tmpdir(), `opencode-run-${crypto.randomUUID()}`);
		fs.mkdirSync(tempDir, { recursive: true });
		this.copyGlobalConfig(tempDir, options.env);

		// Write plugin hook file if hooks are requested (auto-cleaned in finally via tempDir)
		let pluginPath: string | undefined;
		if (options.toolHooks && options.toolHooks.length > 0) {
			pluginPath = path.join(tempDir, 'hook.js');
			fs.writeFileSync(pluginPath, OpenCodeHookTranslator.toPluginJs(options.toolHooks), { encoding: 'utf8' });
		}

		const { command, args, env, tempFile, shell } = buildSpawnParams(
			options,
			true,
			parts,
			needsShell,
			this.maxInlineConfigBytes,
			pluginPath,
			this.shellProbe
		);

		env['XDG_CONFIG_HOME'] = tempDir;

		try {
			return await new Promise<ModelInteractiveResult>((resolve, reject) => {
				// violations-suppress: cli/no-spawn-without-windows-hide windowsHide strips the console handle, so grandchildren (the opencode backend server) allocate a visible console; this stdio:'inherit' spawn must inherit the daemon's hidden console (d032e7e)
				const proc = this.processLauncher.spawn(command, args, {
					cwd: options.workingDir,
					stdio: 'inherit',
					shell,
					env,
				});
				this.currentProcess = proc;
				options.onProcessStarted?.(proc);

				// 'exit' not 'close' -- same reason as launchBackground (backend server keeps pipes open)
				proc.on('exit', code => {
					this.currentProcess = null;
					resolve({ response: '', exitCode: code });
				});
				proc.on('error', reject);
			});
		} finally {
			this.kill();
			this.currentProcess = null;
			this.cleanupTempFile(tempFile);
			this.cleanupTempDir(tempDir);
		}
	}

	public async launchBackground(rawOptions: LaunchOptions): Promise<ModelBackgroundResult> {
		const options = this.withAutoConfig(rawOptions);
		validateLaunchOptions(options);

		const promptBytes = Buffer.byteLength(options.prompt, 'utf8');
		if (promptBytes > MAX_PROMPT_BYTES) {
			throw new PromptTooLargeError(promptBytes, MAX_PROMPT_BYTES);
		}

		const resolved = this.findOpenCodeCommand({ ...process.env, ...(options.env ?? {}) });
		// No await unless a probe is due: callers (and tests) may emit process events right after the call returns
		const probe = this.flagsToProbe(resolved, options);
		if (probe.length > 0) {
			await this.flagProbe.assertSupports(resolved, probe, probeEnv());
		}
		const { parts, needsShell } = resolved;

		// Each subprocess gets an isolated XDG_CONFIG_HOME so plugin state never leaks between runs.
		// We copy the global config.json so auth and model settings are preserved.
		const tempDir = path.join(os.tmpdir(), `opencode-run-${crypto.randomUUID()}`);
		fs.mkdirSync(tempDir, { recursive: true });
		this.copyGlobalConfig(tempDir, options.env);

		// Write plugin hook file if hooks are requested (auto-cleaned in finally via tempDir)
		let pluginPath: string | undefined;
		if (options.toolHooks && options.toolHooks.length > 0) {
			pluginPath = path.join(tempDir, 'hook.js');
			fs.writeFileSync(pluginPath, OpenCodeHookTranslator.toPluginJs(options.toolHooks), { encoding: 'utf8' });
		}

		const { command, args, env, tempFile, shell } = buildSpawnParams(
			options,
			false,
			parts,
			needsShell,
			this.maxInlineConfigBytes,
			pluginPath,
			this.shellProbe
		);

		// Isolate subprocess config from host ~/.config/opencode/
		env['XDG_CONFIG_HOME'] = tempDir;

		try {
			return await new Promise<ModelBackgroundResult>((resolve, reject) => {
				const launchStartTime = Date.now();

				const proc = this.processLauncher.spawn(command, args, {
					cwd: options.workingDir,
					// stdin: 'ignore' -- OpenCode takes the prompt as a positional arg,
					// not stdin. An open stdin pipe causes OpenCode to wait for EOF.
					stdio: ['ignore', 'pipe', 'pipe'],
					shell,
					windowsHide: true,
					env,
				});
				this.currentProcess = proc;
				options.onProcessStarted?.(proc);

				let stdout = '';
				let stderr = '';
				let lineBuffer = '';
				let responseText = '';
				let capturedSessionId = '';
				let costUsd = 0;
				let inputTokens = 0;
				let outputTokens = 0;
				let cacheReadTokens = 0;
				let cacheWriteTokens = 0;
				let firstStepStartFired = false;
				// One step_start per model turn; only the first is forwarded (as system:init), so the count travels on the result
				let stepStartCount = 0;

				const processLine = (line: string): void => {
					let raw: unknown;
					try {
						raw = JSON.parse(line);
					} catch {
						return;
					}
					// Non-object JSON lines (arrays, numbers, strings) carry none of the event keys we read
					if (!isRecord(raw)) {
						return;
					}
					const parsed = raw;

					const eventType = parsed['type'] as string | undefined;
					const sessionID = parsed['sessionID'] as string | undefined;

					// Capture sessionID from any event, first one wins
					if (sessionID && !capturedSessionId) {
						capturedSessionId = sessionID;
					}

					if (eventType === 'step_start') {
						stepStartCount++;
						// A new turn starts here -- discard narration carried over from the previous
						// turn (e.g. "Let me check that file first." before a tool call) so it does not
						// glue, with no separator, onto this turn's text once it becomes the final result.
						responseText = '';
						if (!firstStepStartFired) {
							firstStepStartFired = true;
							const initEvent: StreamJsonEvent = {
								type: 'system',
								subtype: 'init',
								data: {
									session_id: capturedSessionId,
									model: options.model ?? 'opencode',
								},
							};
							options.onStreamEvent?.(initEvent);
						}
					} else if (eventType === 'text') {
						const partValue = parsed['part'];
						const part = isRecord(partValue) ? partValue : undefined;
						const text = part?.['text'] as string | undefined;
						if (text) {
							responseText += text;
							// Emit for streaming display
							if (options.onStreamEvent) {
								options.onStreamEvent({
									type: 'text',
									subtype: 'text',
									data: { text },
								});
							}
						}
					} else if (eventType === 'tool_use') {
						// tool_use events carry tool call details in part.state
						const partValue = parsed['part'];
						const part = isRecord(partValue) ? partValue : undefined;
						const stateValue = part?.['state'];
						const state = isRecord(stateValue) ? stateValue : undefined;
						if (state && options.onStreamEvent) {
							const toolEvent: StreamJsonEvent = {
								type: 'tool_use',
								subtype: 'tool_use',
								data: {
									tool: (part?.['tool'] as string | undefined) ?? '',
									callID: (part?.['callID'] as string | undefined) ?? '',
									input: state['input'],
									output: (state['output'] as string | undefined) ?? '',
									status: (state['status'] as string | undefined) ?? '',
								},
							};
							options.onStreamEvent(toolEvent);
						}
					} else if (eventType === 'step_finish') {
						const partValue = parsed['part'];
						const part = isRecord(partValue) ? partValue : undefined;
						// Every turn is billed on its own: step_finish carries that turn's tokens and cost, not
						// a running total (verified on a real run: a tool-calls turn cost 0.0157, the stop turn
						// after it 0.0014). "error" turns are left out -- unverified, no real capture of one.
						if (part !== undefined && part['reason'] !== 'error') {
							costUsd += (part['cost'] as number | undefined) ?? 0;
							const tokensValue = part['tokens'];
							const tokens = isRecord(tokensValue) ? tokensValue : undefined;
							inputTokens += (tokens?.['input'] as number | undefined) ?? 0;
							outputTokens += (tokens?.['output'] as number | undefined) ?? 0;
							const cacheValue = tokens?.['cache'];
							const cache = isRecord(cacheValue) ? cacheValue : undefined;
							cacheReadTokens += (cache?.['read'] as number | undefined) ?? 0;
							cacheWriteTokens += (cache?.['write'] as number | undefined) ?? 0;
						}
					}
				};

				const flushLineBuffer = (): void => {
					const remaining = lineBuffer.trim();
					if (remaining) {
						processLine(remaining);
					}
					lineBuffer = '';
				};

				proc.stdout?.on('data', (data: Buffer) => {
					const chunk = data.toString();
					stdout += chunk;
					lineBuffer += chunk;

					let newlineIdx: number;
					while ((newlineIdx = lineBuffer.indexOf('\n')) !== -1) {
						const line = lineBuffer.substring(0, newlineIdx).trim();
						lineBuffer = lineBuffer.substring(newlineIdx + 1);
						if (line) {
							processLine(line);
						}
					}
				});

				proc.stderr?.on('data', (data: Buffer) => {
					stderr += data.toString();
				});

				// Use 'exit' not 'close': OpenCode spawns a backend server that inherits
				// the stdio pipes and never closes them. 'exit' fires when the main
				// opencode-run process exits; 'close' would block until the server dies.
				proc.on('exit', code => {
					this.currentProcess = null;
					// Flush any trailing line not terminated by newline
					flushLineBuffer();

					// Fire the result event only when at least one step_start was seen
					if (options.onStreamEvent && firstStepStartFired) {
						const resultEvent: StreamJsonEvent = {
							type: 'result',
							subtype: 'result',
							data: {
								result: responseText,
								cost_usd: costUsd,
								num_turns: stepStartCount,
								duration_ms: Date.now() - launchStartTime,
								modelUsage: {
									opencode: {
										inputTokens,
										outputTokens,
										cacheReadTokens,
										cacheWriteTokens,
									},
								},
							},
						};
						options.onStreamEvent(resultEvent);
					}

					resolve({ stdout, stderr, exitCode: code ?? -1 });
				});
				proc.on('error', reject);
			});
		} finally {
			this.kill();
			this.currentProcess = null;
			this.cleanupTempFile(tempFile);
			this.cleanupTempDir(tempDir);
		}
	}

	public kill(): void {
		try {
			// `ChildProcess.kill()` would end only opencode and leave what it started (tool calls) running.
			const pid = this.currentProcess?.pid;
			if (pid !== undefined) {
				this.processLauncher.killTree(pid, 'SIGKILL');
			}
		} catch (err) {
			console.warn('[OpenCodeModelProvider] kill() failed:', normalizeError(err).message);
		}
	}

	/** See resolveOpenCodeCommand. OPENCODE_MOCK_PATH is read from `env`, which already carries options.env. */
	private findOpenCodeCommand(env: NodeJS.ProcessEnv = process.env): ResolvedOpenCodeCommand {
		return resolveOpenCodeCommand(env, this.processLauncher);
	}

	/**
	 * Fails the step before the run when the binary lacks a flag this launch is about to send.
	 * Only flags tied to an opt-in are probed: the always-sent ones (`--format`) are covered by the
	 * flag contract test, and an older CLI missing them is not a supported install.
	 */
	private flagsToProbe(resolved: ResolvedOpenCodeCommand, options: LaunchOptions): RequiredFlag[] {
		if (resolved.isMock) {
			return [];
		}
		const required: RequiredFlag[] = [];
		if (options.skipPermissions === true) {
			required.push({ flag: '--auto', neededFor: 'skipPermissions: true (auto-approval of tool permissions)' });
		}
		return required;
	}

	private cleanupTempFile(filePath: string | undefined): void {
		if (!filePath) {
			return;
		}
		try {
			fs.unlinkSync(filePath);
		} catch {
			// non-fatal
		}
	}

	private cleanupTempDir(dirPath: string): void {
		try {
			fs.rmSync(dirPath, { recursive: true, force: true });
		} catch {
			// non-fatal
		}
	}

	/**
	 * Load and merge multiple OpenCode config files from OPENCODE_CONFIG env var.
	 * Format: comma or colon-separated paths. Returns merged config object.
	 * Later configs override earlier ones (deep merge for objects, replace for primitives).
	 */
	private loadAndMergeConfigs(configPaths: string[]): Record<string, unknown> {
		let merged: Record<string, unknown> = {};
		for (const configPath of configPaths) {
			// violations-suppress: shared/no-out-of-repo-path expands the leading ~ of an OPENCODE_CONFIG entry to the opencode CLI's own config store under the user's home; that path is owned by the external CLI, not by this repo
			const resolvedPath = toNodeReadablePath(configPath.replace(/^~/, os.homedir()));
			if (!fs.existsSync(resolvedPath)) {
				// Throws rather than warns. A missing config means the models it declared are absent,
				// and opencode reports that as "Unexpected server error" -- so a console.warn here
				// bought a failure much later with no visible cause.
				throw new Error(
					`OPENCODE_CONFIG names "${configPath}", which does not exist${resolvedPath === configPath ? '' : ` (resolved to "${resolvedPath}")`}. Fix the path, or remove it to use the global opencode config.`
				);
			}
			try {
				const content = fs.readFileSync(resolvedPath, 'utf8');
				const config: unknown = JSON.parse(content);
				if (!isRecord(config)) {
					console.warn(`[OpenCodeModelProvider] Config file is not a JSON object, ignored: ${resolvedPath}`);
					continue;
				}
				merged = this.deepMerge(merged, config);
			} catch (err) {
				console.warn(
					`[OpenCodeModelProvider] Failed to load config ${resolvedPath}:`,
					normalizeError(err).message
				);
			}
		}
		return merged;
	}

	/**
	 * Deep merge two objects. Later object overrides earlier one.
	 * Arrays are replaced, not merged.
	 */
	private deepMerge(target: Record<string, unknown>, source: Record<string, unknown>): Record<string, unknown> {
		const result = { ...target };
		for (const [key, value] of Object.entries(source)) {
			const existing = result[key];
			// Merge only when both sides are plain objects; arrays and primitives are replaced
			if (isRecord(value) && isRecord(existing)) {
				result[key] = this.deepMerge(existing, value);
			} else {
				result[key] = value;
			}
		}
		return result;
	}

	/**
	 * Copy the user's global OpenCode config.json into the isolated tempDir so the subprocess
	 * retains auth and model settings while being isolated from global plugin state.
	 * If OPENCODE_CONFIG env var is set, merge multiple config files before copying.
	 */
	private copyGlobalConfig(tempDir: string, stepEnv?: Record<string, string>): void {
		let config: Record<string, unknown> | null = null;

		// The step's own OPENCODE_CONFIG wins over the daemon's. Reading only process.env made a
		// per-step config silently do nothing -- which is precisely what per-step `env` was added
		// for: one flow using different opencode configs in different steps.
		const multiConfigEnv = stepEnv?.['OPENCODE_CONFIG'] ?? process.env['OPENCODE_CONFIG'];
		if (multiConfigEnv) {
			const configPaths = splitConfigPaths(multiConfigEnv);
			if (configPaths.length > 0) {
				config = this.loadAndMergeConfigs(configPaths);
			}
		}

		// Fallback to single global config if no multi-config or merge failed
		if (!config || Object.keys(config).length === 0) {
			const candidates = [
				// violations-suppress: shared/no-out-of-repo-path reads the opencode CLI's own global config under the user's home; that path is owned by the external CLI, not by this repo
				path.join(os.homedir(), '.config', 'opencode', 'config.json'),
				...(process.env['LOCALAPPDATA']
					? [path.join(process.env['LOCALAPPDATA'], 'opencode', 'config.json')]
					: []),
				...(process.env['APPDATA'] ? [path.join(process.env['APPDATA'], 'opencode', 'config.json')] : []),
			];
			const src = candidates.find(p => fs.existsSync(p));
			if (!src) {
				return;
			}
			try {
				const content = fs.readFileSync(src, 'utf8');
				const parsedConfig: unknown = JSON.parse(content);
				if (!isRecord(parsedConfig)) {
					console.warn(`[OpenCodeModelProvider] Global config is not a JSON object, ignored: ${src}`);
					return;
				}
				config = parsedConfig;
			} catch (err) {
				console.warn(`[OpenCodeModelProvider] Failed to load global config:`, normalizeError(err).message);
				return;
			}
		}

		// Write merged config to temp dir
		if (config && Object.keys(config).length > 0) {
			const destDir = path.join(tempDir, 'opencode');
			fs.mkdirSync(destDir, { recursive: true });
			fs.writeFileSync(path.join(destDir, 'config.json'), JSON.stringify(config, null, 2), { encoding: 'utf8' });
		}
	}
}
