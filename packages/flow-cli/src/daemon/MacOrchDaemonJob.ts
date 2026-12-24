import { execFile } from 'node:child_process';
import * as os from 'node:os';

/** Outcome of one external command; a non-zero exit is data, `code: null` means the command could not be run at all. */
export interface CommandResult {
	code: number | null;
	stdout: string;
	stderr: string;
}

export interface MacOrchDaemonJobDeps {
	/** Runs `orch <args>`. */
	runOrch: (args: string[]) => Promise<CommandResult>;
	/** Runs `launchctl <args>`. Rejects only when launchctl cannot be run at all. */
	runLaunchctl: (args: string[]) => Promise<CommandResult>;
	/** Absolute path of the node executable of the job. */
	nodePath: string;
	/** Absolute path of the flow bundle of the job. */
	bundlePath: string;
	/** Daemon directory: its `config.port` is the liveness file of the job. */
	daemonDir: string;
	/**
	 * Launch folder of the job (`--cwd`). The daemon loads the plugins declared by the PROJECT of its launch folder, and prints
	 * "No project plugin config loaded" when the folder is in no project: on a worker, whose plugins come from its worker sources,
	 * the home directory is right; a Mac whose project config declares plugins must use that project's folder instead.
	 */
	launchDir: string;
}

/** Id of the orch job that keeps the flow daemon alive in the graphical session. */
export const ORCH_DAEMON_JOB_ID = 'flow-daemon';

/** `orch` exit codes (its --help): 2 = orchestrator daemon not running, 3 = job not found. */
const ORCH_DAEMON_NOT_RUNNING = 2;
const ORCH_JOB_NOT_FOUND = 3;

function quote(value: string): string {
	return `"${value.replace(/(["\\$`])/g, '\\$1')}"`;
}

/**
 * The macOS daemon is kept alive by an orch job (supervised, restarted after ANY exit, liveness on the daemon's port file)
 * that runs in the user's graphical (Aqua) launchd session. A daemon spawned from an ssh shell would live in the
 * 'Background' session, where sbx cannot read the Docker credentials: flow never spawns one there, it triggers the job.
 */
export class MacOrchDaemonJob {
	constructor(private readonly deps: MacOrchDaemonJobDeps) {}

	/** The launchd session of the calling process (`launchctl managername`): 'Aqua', 'Background', ... */
	async sessionName(): Promise<string> {
		const result = await this.deps.runLaunchctl(['managername']);
		if (result.code !== 0 || result.stdout.trim() === '') {
			throw new Error(
				`'launchctl managername' failed (exit ${String(result.code)}): ${result.stderr.trim() || '(no stderr)'}. Cannot tell which launchd session this process runs in.`
			);
		}
		return result.stdout.trim();
	}

	/** The command that creates the job, to print in every error that says it is missing. */
	addCommand(): string {
		const { nodePath, bundlePath, daemonDir, launchDir } = this.deps;
		return [
			`orch add startup ${ORCH_DAEMON_JOB_ID}`,
			`--command ${quote(`${nodePath} ${bundlePath}`)}`,
			`--cwd ${quote(launchDir)}`,
			'--env FLOW_DAEMON_MODE=1',
			'--timeout 0 --restart-on-exit',
			`--liveness-strategy portFile --liveness-port-file ${quote(`${daemonDir}/config.port`)}`,
		].join(' ');
	}

	/** Starts the job (a no-op for orch when the daemon is already alive). Throws an actionable error, never spawns. */
	async trigger(): Promise<void> {
		const result = await this.deps.runOrch(['trigger', ORCH_DAEMON_JOB_ID]);
		if (result.code === 0) {
			return;
		}
		const why =
			`The flow daemon must run in the graphical session of this Mac (a daemon started from this ssh/background session cannot give sbx the Docker credentials), so flow did not start it itself. ` +
			`The job's --cwd is the folder the daemon loads its project plugin config from: if a registered project of this Mac declares plugins, use that project's folder instead of ${this.deps.launchDir}.`;
		if (result.code === null) {
			throw new Error(
				`${why} 'orch' cannot be run (${result.stderr.trim()}): install the orchestrator (orch) on this Mac and create the job: ${this.addCommand()}`
			);
		}
		if (result.code === ORCH_JOB_NOT_FOUND) {
			throw new Error(`${why} The orch job '${ORCH_DAEMON_JOB_ID}' does not exist. Create it once: ${this.addCommand()}`);
		}
		if (result.code === ORCH_DAEMON_NOT_RUNNING) {
			throw new Error(
				`${why} The orchestrator daemon is not running (orch exit 2): it starts at login of the Mac's user, so log in on the Mac's screen once, or start it with 'orch start'. orch said: ${result.stderr.trim() || result.stdout.trim() || '(no output)'}`
			);
		}
		throw new Error(
			`${why} 'orch trigger ${ORCH_DAEMON_JOB_ID}' failed (exit ${String(result.code)}): ${result.stderr.trim() || result.stdout.trim() || '(no output)'}`
		);
	}
}

export function runCommand(command: string, args: string[]): Promise<CommandResult> {
	return new Promise(resolve => {
		execFile(command, args, { encoding: 'utf8' }, (error, stdout, stderr) => {
			if (error === null) {
				resolve({ code: 0, stdout, stderr });
			} else if (typeof error.code === 'number') {
				resolve({ code: error.code, stdout, stderr });
			} else {
				resolve({ code: null, stdout, stderr: `${command} ${args.join(' ')}: ${error.message}` });
			}
		});
	});
}

/** The job wired to the real `orch` and `launchctl`, for the flow bundle at `bundlePath`. */
export function createRealMacOrchDaemonJob(bundlePath: string, daemonDir: string): MacOrchDaemonJob {
	return new MacOrchDaemonJob({
		runOrch: args => runCommand('orch', args),
		runLaunchctl: async args => {
			const result = await runCommand('launchctl', args);
			if (result.code === null) {
				throw new Error(`Cannot run 'launchctl ${args.join(' ')}': ${result.stderr}`);
			}
			return result;
		},
		nodePath: process.execPath,
		bundlePath,
		daemonDir,
		launchDir: os.homedir(),
	});
}
