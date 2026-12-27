import * as os from 'node:os';
import { getBareErrorMessage } from 'shared-common/utils/getBareErrorMessage';

import { HostEnvironment } from '../workspace/HostEnvironment';
import { HostPathFormatter } from '../workspace/HostPathFormatter';
import { describeSupportedSbxVersions, isSupportedSbxVersion, supportedSbxReleaseUrls } from './PinnedSbxVersion';
import { PrivateEnvFile } from '../secret-files/PrivateEnvFile';
import { SandboxError } from '../common/SandboxError';
import type { SandboxLog } from '../common/SandboxLog';
import { SandboxRequestValidator } from '../runtime/SandboxRequestValidator';
import type {
	CopyInRequest,
	CopyOutRequest,
	CreateSandboxRequest,
	ExecRequest,
	ExecResult,
	NetworkRuleRequest,
	SandboxInfo,
	SandboxRuntime,
	SecretRemoveRequest,
	SecretRequest,
	ServiceSecretRequest,
} from '../SandboxRuntime';
import { type SbxBinary, SbxBinaryLocator } from './SbxBinaryLocator';
import type {
	NetworkPolicySummary,
	SbxDiagnoseReport,
	SbxIntrospection,
	SbxVersionInfo,
	SettingValue,
} from './SbxIntrospection';
import { SbxOutputParser } from './SbxOutputParser';
import { SbxProcess, type SbxProcessResult } from './SbxProcess';
import { SbxStartNoticeFilter } from './SbxStartNoticeFilter';
import { WorkerCredentialFilter } from '../credentials/WorkerCredentialFilter';

export interface SbxCliRuntimeOptions {
	/** Executable path. Default: SBX_MOCK_PATH, SBX_PATH, the Windows install directory, then PATH. */
	binaryPath?: string;
	/** Environment of the sbx child. Default: process.env. */
	env?: NodeJS.ProcessEnv;
	platform?: NodeJS.Platform;
	/** Where private env files are created. Default: os.tmpdir(). */
	tempDirectory?: string;
	/** Time limit of every command except create. Default 120 s. */
	commandTimeoutMs?: number;
	/** Time limit of create (a cold image pull takes minutes). Default 10 min. */
	createTimeoutMs?: number;
	/** Time limit of exec. Default: none (a step decides), pass an AbortSignal to stop it. */
	execTimeoutMs?: number;
	/** Where notices go (an older sbx refusing `--header`). Default: standard error, as `info: <message>`. */
	log?: SandboxLog;
}

const DEFAULT_COMMAND_TIMEOUT_MS = 120_000;
const DEFAULT_CREATE_TIMEOUT_MS = 600_000;
/** `sbx create` refused the mounts (live text of sbx 0.57.0: "error: mount policy denied: <path>: fs:mount:read denied: denied by policy"). */
const MOUNT_POLICY_DENIED = /mount policy denied/;
/** `sbx exec` on a missing sandbox exits 125 (sbx 0.51.0, fixture err-exec-missing); the other verbs exit 1. */
const EXEC_SANDBOX_NOT_FOUND_EXIT_CODE = 125;
/** Largest timer value Node accepts; stands for "no limit". */
const NO_TIMEOUT_MS = 2 ** 31 - 1;
/** Variables whose value is printed in the set-custom spawn line (FLOW-62); every other value stays out of the log. */
const SPAWN_LOG_VALUE_VARIABLES = [
	'HOME',
	'USERPROFILE',
	'XDG_RUNTIME_DIR',
	'XDG_CONFIG_HOME',
	'XDG_DATA_HOME',
	'DOCKER_HOST',
];
/** sbx 0.51.0 refuses `secret set-custom --header` without --cloud with this text (live probe). */
const HEADER_CLOUD_ONLY = /--header is only supported with --cloud/;

/**
 * The only class that builds `sbx` command lines.
 *
 * Rules enforced here for every call:
 * - `shell: false` and argument arrays (SbxProcess), hidden window, `MSYS_NO_PATHCONV=1` in the child
 *   environment (Git Bash would otherwise rewrite `-w /c/dir` into `<drive>:/dir`).
 * - `--cpus` and `-m` are always passed to `create` (sbx defaults to 20 CPUs and half of the RAM).
 * - Policy rules and secrets always carry `--sandbox`; no method can add a machine-wide rule.
 * - Environment values go through a private `--env-file`, secrets are read by sbx from a command: neither
 *   appears on a command line.
 * - The sbx version must be one of SUPPORTED_SBX_VERSIONS, checked once per instance before the first command.
 */
export class SbxCliRuntime implements SandboxRuntime, SbxIntrospection {
	private readonly env: NodeJS.ProcessEnv;
	private readonly platform: NodeJS.Platform;
	private readonly tempDirectory: string;
	private readonly commandTimeoutMs: number;
	private readonly createTimeoutMs: number;
	private readonly execTimeoutMs: number;
	private readonly paths: HostPathFormatter;
	private readonly parser = new SbxOutputParser();
	private readonly validator = new SandboxRequestValidator();
	private readonly process = new SbxProcess();
	private binary: SbxBinary | undefined;
	private verified: Promise<void> | undefined;

	constructor(private readonly options: SbxCliRuntimeOptions = {}) {
		this.platform = options.platform ?? process.platform;
		// A daemon started with an isolated home carries the real user directories in FLOW_SANDBOX_HOST_*: sbx needs them (login state).
		this.env = {
			...WorkerCredentialFilter.apply(HostEnvironment.restoreFor(options.env ?? process.env)),
			MSYS_NO_PATHCONV: '1',
		};
		this.tempDirectory = options.tempDirectory ?? os.tmpdir();
		this.commandTimeoutMs = options.commandTimeoutMs ?? DEFAULT_COMMAND_TIMEOUT_MS;
		this.createTimeoutMs = options.createTimeoutMs ?? DEFAULT_CREATE_TIMEOUT_MS;
		this.execTimeoutMs = options.execTimeoutMs ?? NO_TIMEOUT_MS;
		this.paths = new HostPathFormatter(this.platform);
	}

	// ---- SandboxRuntime ----

	async create(request: CreateSandboxRequest): Promise<void> {
		this.validator.create(request);
		const args = [
			'create',
			'--name',
			request.name,
			'--cpus',
			String(request.cpus),
			'-m',
			request.memory.toLowerCase(),
		];
		if (request.image !== undefined) {
			args.push('-t', request.image);
		}
		if (request.pull !== undefined) {
			args.push('--pull', request.pull);
		}
		args.push(request.agent);
		for (const mount of request.mounts) {
			const native = this.paths.toNative(mount.hostPath, 'Mount path');
			args.push(mount.readOnly === true ? `${native}:ro` : native);
		}
		try {
			await this.runChecked(args, this.createTimeoutMs, request.name);
		} catch (error) {
			if (!(error instanceof SandboxError) || !MOUNT_POLICY_DENIED.test(error.stderr ?? '')) {
				throw error;
			}
			await this.recoverFromStaleDaemon(args, request.name, error);
		}
		await this.absorbFirstBashBanner(request.name);
	}

	/**
	 * FLOW-87. A long-running sbx daemon can start refusing every mount ("mount policy denied ... denied by policy") while
	 * `sbx diagnose` still says authenticated: its log then says `policy_deny_reason=authentication_required` and only a daemon
	 * restart cures it (live, mac-m2 2026-12-24). The text printed by the CLI cannot tell this from a real policy denial, so the
	 * daemon is restarted ONCE and the create is retried ONCE; a second refusal is reported with what was seen and done.
	 * A restart stops the running sandboxes: it is refused (and said so) while any other sandbox is running.
	 */
	private async recoverFromStaleDaemon(
		args: readonly string[],
		sandbox: string,
		denied: SandboxError
	): Promise<void> {
		const firstLine = (denied.stderr ?? '').split('\n').find(line => line.startsWith('error:')) ?? denied.message;
		const running = (await this.list()).filter(info => info.status === 'running' && info.name !== sandbox);
		if (running.length > 0) {
			throw new SandboxError(
				'command-failed',
				`sbx refused the mounts of "${sandbox}" (${firstLine}). This may be a stale sbx daemon (its log says "authentication_required" while "sbx diagnose" says authenticated), ` +
					`which a daemon restart cures, but ${running.length} other sandbox(es) are running (${running.map(info => info.name).join(', ')}) and a restart would stop them: nothing was restarted. ` +
					'Run "sbx daemon restart" once they are over; if the refusal stays, the sbx policy really denies these paths ("sbx policy ls").',
				{ sandbox, argv: denied.argv, exitCode: denied.exitCode, stderr: denied.stderr }
			);
		}
		this.options.log?.warn(
			`sbx refused the mounts of "${sandbox}" (${firstLine}); restarting the sbx daemon once (a stale daemon does this) and retrying the create.`
		);
		await this.runChecked(['daemon', 'restart'], this.commandTimeoutMs);
		try {
			await this.runChecked(args, this.createTimeoutMs, sandbox);
		} catch (error) {
			if (!(error instanceof SandboxError) || !MOUNT_POLICY_DENIED.test(error.stderr ?? '')) {
				throw error;
			}
			throw new SandboxError(
				'command-failed',
				`sbx refused the mounts of "${sandbox}" (${firstLine}); the sbx daemon was restarted ("sbx daemon restart") and the create retried once: sbx refused again (${(error.stderr ?? '').split('\n').find(line => line.startsWith('error:')) ?? getBareErrorMessage(error)}). ` +
					'The sbx policy denies these paths: read "sbx policy ls" and the sandboxd daemon.log (reason and matched rule are logged there).',
				{ sandbox, argv: error.argv, exitCode: error.exitCode, stderr: error.stderr }
			);
		}
		this.options.log?.info(`The create of "${sandbox}" succeeded after the sbx daemon restart.`);
	}

	/**
	 * The default sbx templates print a banner on the stdout of the FIRST bash of a sandbox (/etc/bash.bashrc sources
	 * /etc/profile.d/01-dhi.sh, which then leaves a marker; fixture exec-first-after-create). Nothing turns it off: no flag,
	 * setting or variable (NO_COLOR only removes the colors). Whatever runs first would find it in its output, a model
	 * tool included, so a bash that prints nothing runs here, once, and its output is discarded. Images that print no banner
	 * pay one exec. A sandbox without bash cannot run anything this package starts, so it is reported now.
	 */
	private async absorbFirstBashBanner(sandbox: string): Promise<void> {
		const result = await this.execWithin({ sandbox, command: ['bash', '-c', 'true'] }, this.commandTimeoutMs);
		if (result.exitCode !== 0) {
			throw new SandboxError(
				'command-failed',
				`Sandbox "${sandbox}" was created, but "bash -c true" failed in it (exit ${result.exitCode}: ${result.stderr.trim() || result.stdout.trim() || 'no output'}). ` +
					`flow-sandbox needs bash in the image; use an image that has it. The sandbox exists: a direct caller removes it with "sbx rm --force ${sandbox}" (the sandbox lifecycle does so itself).`,
				{ sandbox, exitCode: result.exitCode, stderr: result.stderr }
			);
		}
	}

	async exec(request: ExecRequest): Promise<ExecResult> {
		return this.execWithin(request, this.execTimeoutMs);
	}
	/** `exec` with its own time limit: the limit of a step is not the one of a housekeeping command. */ private async execWithin(
		request: ExecRequest,
		timeoutMs: number
	): Promise<ExecResult> {
		this.validator.exec(request);
		await this.ensureVerified();

		const envFile =
			request.env !== undefined && Object.keys(request.env).length > 0
				? PrivateEnvFile.create(this.tempDirectory, request.env)
				: undefined;
		try {
			const args = ['exec'];
			if (request.stdin !== undefined) {
				args.push('-i');
			}
			if (envFile !== undefined) {
				args.push('--env-file', this.paths.toNative(envFile.filePath, 'Env file path'));
			}
			if (request.cwd !== undefined) {
				args.push('-w', request.cwd);
			}
			args.push(request.sandbox, '--', ...request.command);

			// `sbx exec` announces on stderr that it started a stopped sandbox (fixture exec-after-stop): not the command's output.
			const startNotice =
				request.onStderr === undefined
					? undefined
					: new SbxStartNoticeFilter(request.sandbox, request.onStderr);
			const raw = await this.process
				.run({
					binary: this.requireBinary(),
					args,
					env: this.env,
					stdin: request.stdin,
					onStdout: request.onStdout,
					onStderr: startNotice === undefined ? undefined : text => startNotice.push(text),
					signal: request.signal,
					timeoutMs,
				})
				.finally(() => startNotice?.finish());
			const result = { ...raw, stderr: SbxStartNoticeFilter.strip(request.sandbox, raw.stderr) };
			// A program inside the sandbox can print the same text and exit 1: only the sandbox list can tell.
			if (
				this.isSandboxNotFound(result, request.sandbox, EXEC_SANDBOX_NOT_FOUND_EXIT_CODE) &&
				!(await this.exists(request.sandbox))
			) {
				throw this.notFound(request.sandbox, args, result);
			}
			return result;
		} finally {
			envFile?.dispose();
		}
	}

	async stop(name: string): Promise<void> {
		this.validator.name(name);
		await this.runChecked(['stop', name], this.commandTimeoutMs, name);
	}

	/** sbx has no `start` verb: `exec` starts a stopped sandbox, so a trivial command does it. */
	async start(name: string): Promise<void> {
		const result = await this.exec({ sandbox: name, command: ['true'] });
		if (result.exitCode !== 0) {
			throw new SandboxError(
				'command-failed',
				`Starting sandbox "${name}" failed: the probe command exited with ${result.exitCode}. stderr: ${result.stderr.trim()}`,
				{ sandbox: name, exitCode: result.exitCode, stderr: result.stderr }
			);
		}
	}

	async remove(name: string): Promise<void> {
		this.validator.name(name);
		// --force: without it sbx asks for confirmation, which cannot be answered without a terminal.
		await this.runChecked(['rm', '--force', name], this.commandTimeoutMs, name);
	}

	async list(): Promise<SandboxInfo[]> {
		const result = await this.runChecked(['ls', '--json'], this.commandTimeoutMs);
		return this.parser.parseList(result.stdout);
	}

	async copyIn(request: CopyInRequest): Promise<void> {
		this.validator.name(request.sandbox);
		const sandboxPath = this.validator.sandboxPath(request.sandboxPath);
		const host = this.paths.toNative(request.hostPath, 'Copy source path');
		await this.runChecked(
			['cp', host, `${request.sandbox}:${sandboxPath}`],
			this.commandTimeoutMs,
			request.sandbox
		);
	}

	async copyOut(request: CopyOutRequest): Promise<void> {
		this.validator.name(request.sandbox);
		const sandboxPath = this.validator.sandboxPath(request.sandboxPath);
		const host = this.paths.toNative(request.hostPath, 'Copy destination path');
		await this.runChecked(
			['cp', `${request.sandbox}:${sandboxPath}`, host],
			this.commandTimeoutMs,
			request.sandbox
		);
	}

	async allowNetwork(request: NetworkRuleRequest): Promise<void> {
		this.validator.name(request.sandbox);
		const resources = this.validator.resources(request.resources).join(',');
		await this.runChecked(
			['policy', 'allow', 'network', '--sandbox', request.sandbox, resources],
			this.commandTimeoutMs,
			request.sandbox
		);
	}

	async removeNetwork(request: NetworkRuleRequest): Promise<void> {
		this.validator.name(request.sandbox);
		const resources = this.validator.resources(request.resources).join(',');
		// --force: without it a non-interactive call is refused.
		try {
			await this.runChecked(
				['policy', 'rm', 'network', '--sandbox', request.sandbox, '--resource', resources, '--force'],
				this.commandTimeoutMs,
				request.sandbox
			);
		} catch (error) {
			// For a sandbox that is gone sbx does not say "sandbox not found" but "no scoped policy found for sandbox", or, when
			// another sandbox holds a rule for the same resource, "... is covered by rule ... in sandbox ..., not in sandbox ..."
			// (both observed, 0.49.2). The same texts can also mean "no such rule", so existence decides.
			if (
				error instanceof SandboxError &&
				error.kind === 'command-failed' &&
				/no scoped policy found for sandbox|is covered by rule .* not in sandbox/.test(error.stderr ?? '') &&
				!(await this.exists(request.sandbox))
			) {
				throw new SandboxError(
					'not-found',
					`Sandbox "${request.sandbox}" does not exist (sbx: ${error.stderr?.split('\n')[0]?.trim()}). It may have been removed or never created; list sandboxes with "sbx ls".`,
					{
						sandbox: request.sandbox,
						argv: error.argv,
						exitCode: error.exitCode,
						stderr: error.stderr,
						cause: error,
					}
				);
			}
			throw error;
		}
	}

	async setSecret(request: SecretRequest): Promise<void> {
		this.validator.secret(request);
		const build = (header: string | undefined): string[] => {
			const args = ['secret', 'set-custom', '--sandbox', request.sandbox];
			for (const host of request.hosts) args.push('--host', host);
			if (header !== undefined) {
				args.push('--header', header);
			}
			args.push('--env', request.envVar, '--placeholder', request.placeholder, '--command', request.valueCommand);
			return args;
		};
		try {
			await this.runChecked(build(request.header), this.commandTimeoutMs, request.sandbox, undefined, binary =>
				this.logSetCustomSpawn(request.sandbox, binary, build(request.header))
			);
		} catch (error) {
			if (
				request.header === undefined ||
				!(error instanceof SandboxError) ||
				!HEADER_CLOUD_ONLY.test(error.stderr ?? '')
			) {
				throw error;
			}
			// An older sbx (0.51.0, observed) refuses --header for a local secret and replaces the placeholder everywhere; the second failure, if any, is thrown as usual.
			const notice =
				'sbx does not accept --header for a local secret (older sbx): registered without it; the placeholder is replaced wherever the sandbox sends it';
			if (this.options.log !== undefined) {
				this.options.log.info(notice);
			} else {
				console.error(`info: ${notice}`);
			}
			await this.runChecked(build(undefined), this.commandTimeoutMs, request.sandbox, undefined, binary =>
				this.logSetCustomSpawn(request.sandbox, binary, build(undefined))
			);
		}
	}

	/**
	 * One info line with what the child of `sbx secret set-custom` really gets, to compare with a hand-made child process launch, see FLOW-62.
	 * Environment values are never printed except the SPAWN_LOG_VALUE_VARIABLES, the PATH length and SBX_* as <set>.
	 */
	private logSetCustomSpawn(sandbox: string, binary: SbxBinary, args: readonly string[]): void {
		const log = this.options.log;
		if (log === undefined) {
			return;
		}
		const names = Object.keys(this.env).sort();
		const values: string[] = SPAWN_LOG_VALUE_VARIABLES.map(name => {
			const value = this.env[name];
			return `${name}=${value === undefined ? '<unset>' : JSON.stringify(value)}`;
		});
		values.push(`PATH_length=${this.env['PATH']?.length ?? this.env['Path']?.length ?? '<unset>'}`);
		for (const name of names)
			if (name.startsWith('SBX_')) {
				values.push(`${name}=<set>`);
			}
		// SbxProcess sets no cwd (the child inherits ours) and ignores stdin when the request has none.
		log.info(
			`sbx secret set-custom spawn: sandbox=${sandbox} binary=${binary.command} argv=${JSON.stringify([...binary.prefixArgs, ...args])} ` +
				`cwd=${process.cwd()} stdin=none env=names[${names.join(',')}] values[${values.join(' ')}]`
		);
	}

	async setServiceSecret(request: ServiceSecretRequest): Promise<void> {
		this.validator.serviceSecret(request);
		// sbx 0.49.2 stores a secret scoped to a sandbox that does not exist (observed) and the next sandbox of that
		// name would inherit it, so existence is checked here.
		if (!(await this.exists(request.sandbox))) {
			throw new SandboxError(
				'not-found',
				`Sandbox "${request.sandbox}" does not exist, so no secret was stored for it (sbx itself would have accepted the name and kept the secret for a later sandbox of that name). Create the sandbox first.`,
				{ sandbox: request.sandbox }
			);
		}
		// The key goes through standard input (documented non-interactive form), never through the arguments.
		await this.runChecked(
			['secret', 'set', request.service, '--sandbox', request.sandbox],
			this.commandTimeoutMs,
			request.sandbox,
			`${request.value}\n`
		);
	}

	async removeSecret(request: SecretRemoveRequest): Promise<void> {
		this.validator.name(request.sandbox);
		this.validator.placeholder(request.placeholder);
		await this.runChecked(
			['secret', 'rm', '--sandbox', request.sandbox, '--placeholder', request.placeholder, '--force'],
			this.commandTimeoutMs,
			request.sandbox
		);
	}

	// ---- SbxIntrospection ----

	async readVersion(): Promise<SbxVersionInfo> {
		const binary = this.requireBinary();
		const result = await this.runUnverified(['version']);
		this.throwIfFailed(['version'], result);
		const parsed = this.parser.parseVersion(result.stdout);
		return { ...parsed, binaryPath: binary.displayPath };
	}

	async readDiagnose(): Promise<SbxDiagnoseReport> {
		const result = await this.runChecked(['diagnose', '--json'], this.commandTimeoutMs);
		return this.parser.parseDiagnose(result.stdout);
	}

	async readNetworkPolicy(): Promise<NetworkPolicySummary> {
		const result = await this.runChecked(['policy', 'ls', '--json'], this.commandTimeoutMs);
		return this.parser.parseNetworkPolicy(result.stdout);
	}

	async readSetting(key: string): Promise<SettingValue | undefined> {
		const result = await this.runChecked(['settings', 'ls', '--json'], this.commandTimeoutMs);
		return this.parser.parseSettings(result.stdout).get(key);
	}

	async readSettingText(key: string): Promise<string> {
		const result = await this.runChecked(['settings', 'get', key], this.commandTimeoutMs);
		return this.parser.parseSettingText(key, result.stdout);
	}

	// ---- internals ----

	private requireBinary(): SbxBinary {
		this.binary ??= new SbxBinaryLocator({
			binaryPath: this.options.binaryPath,
			env: this.env,
			platform: this.platform,
			nodeExecutable: process.execPath,
		}).locate();
		return this.binary;
	}

	/** Checks the pinned version once; a failure is not cached so a fixed installation is picked up. */
	private ensureVerified(): Promise<void> {
		this.verified ??= this.verifyVersion().catch((error: unknown) => {
			this.verified = undefined;
			throw error;
		});
		return this.verified;
	}

	private async verifyVersion(): Promise<void> {
		const found = await this.readVersion();
		if (!isSupportedSbxVersion(found.version)) {
			throw new SandboxError(
				'version-mismatch',
				`sbx ${found.version} found at ${found.binaryPath}, but flow-sandbox is validated against sbx ${describeSupportedSbxVersions()} only. ` +
					`Install one of them (${supportedSbxReleaseUrls()}) or point SBX_PATH / the "binaryPath" option to it. ` +
					'To adopt the newer sbx instead, refresh the fixtures (scripts/CaptureSbxFixtures.mjs), run the live check ' +
					'(scripts/live/SbxLiveCheck.mjs) and add the version to SUPPORTED_SBX_VERSIONS in src/sbx/PinnedSbxVersion.ts.'
			);
		}
	}

	private async runUnverified(args: readonly string[]): Promise<SbxProcessResult> {
		return this.process.run({
			binary: this.requireBinary(),
			args,
			env: this.env,
			timeoutMs: this.commandTimeoutMs,
		});
	}

	private async runChecked(
		args: readonly string[],
		timeoutMs: number,
		sandbox?: string,
		stdin?: string,
		beforeRun?: (binary: SbxBinary) => void
	): Promise<SbxProcessResult> {
		await this.ensureVerified();
		const binary = this.requireBinary();
		beforeRun?.(binary);
		const result = await this.process.run({ binary, args, env: this.env, timeoutMs, stdin });
		this.throwIfFailed(args, result, sandbox);
		return result;
	}

	private throwIfFailed(args: readonly string[], result: SbxProcessResult, sandbox?: string): void {
		if (result.exitCode === 0) {
			return;
		}
		const stderr = result.stderr.trim();
		// These commands are sbx's own, never a program inside the sandbox, so its error text is trustworthy.
		if (sandbox !== undefined && this.isSandboxNotFound(result, sandbox)) {
			throw this.notFound(sandbox, args, result);
		}
		if (/already exists/i.test(stderr)) {
			throw new SandboxError(
				'already-exists',
				`sbx ${args.slice(0, 2).join(' ')} failed: ${stderr}. Choose another name or remove the existing sandbox first.`,
				{ sandbox, argv: args, exitCode: result.exitCode, stderr }
			);
		}
		throw new SandboxError(
			'command-failed',
			`sbx ${args.slice(0, 3).join(' ')} failed with exit code ${result.exitCode}: ${stderr === '' ? '(no error output)' : stderr}`,
			{ sandbox, argv: args, exitCode: result.exitCode, stderr }
		);
	}

	private async exists(sandbox: string): Promise<boolean> {
		return (await this.list()).some(info => info.name === sandbox);
	}

	private isSandboxNotFound(result: SbxProcessResult, sandbox: string, exitCode = 1): boolean {
		// Only sbx's own failure counts: the command inside the sandbox can print anything and exit 1.
		return (
			result.exitCode === exitCode &&
			result.stdout === '' &&
			result.stderr.startsWith(`error: sandbox '${sandbox}' not found`)
		);
	}

	private notFound(sandbox: string, args: readonly string[], result: SbxProcessResult): SandboxError {
		return new SandboxError(
			'not-found',
			`Sandbox "${sandbox}" does not exist (sbx: ${result.stderr.split('\n')[0]?.trim()}). It may have been removed or never created; list sandboxes with "sbx ls".`,
			{ sandbox, argv: args, exitCode: result.exitCode, stderr: result.stderr }
		);
	}
}
