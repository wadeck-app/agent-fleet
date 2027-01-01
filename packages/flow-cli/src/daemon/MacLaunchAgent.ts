import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { hostHomeDirectory } from 'shared-common/utils/HostHomeDirectory';

import { type CommandResult, runCommand } from './CommandRunner';
import { buildLaunchAgentPlist, readLaunchAgentConfigHome } from './MacLaunchAgentPlist';

/** Label of the flow-owned launchd agent that keeps the flow daemon alive in the graphical session. */
export const LAUNCH_AGENT_LABEL = 'com.wadeck-app.flow-daemon';

/** What `flow daemon uninstall-agent` is called, printed wherever the agent is mentioned. */
export const UNINSTALL_AGENT_COMMAND = 'flow daemon uninstall-agent';

/** `launchctl print` of an unknown service exits 113 ("Could not find service"); `bootout` of one exits 3 or 113. */
const LAUNCHCTL_SERVICE_NOT_FOUND_CODES = [3, 113];

/** The few file operations of the agent, so tests never touch a real home directory. */
export interface LaunchAgentFileSystem {
	/** Content, or null when the file does not exist. */
	read: (file: string) => string | null;
	write: (file: string, content: string) => void;
	makeDirectory: (directory: string) => void;
	/** Returns false when the file did not exist. */
	remove: (file: string) => boolean;
}

export interface MacLaunchAgentDeps {
	/** Runs `launchctl <args>`. Rejects only when launchctl cannot be run at all. */
	runLaunchctl: (args: string[]) => Promise<CommandResult>;
	fileSystem: LaunchAgentFileSystem;
	/** Numeric user id: the agent lives in the `gui/<uid>` domain. */
	uid: number;
	/** Home of the process (the home directory, honours HOME): the plist goes under it. */
	homeDirectory: string;
	/** Home of the account in the user database: a launchd agent belongs to the account, never to an overridden HOME (a test home must not load anything into the real launchd). */
	accountHomeDirectory: string;
	/** Absolute path of the node executable of the agent. */
	nodePath: string;
	/** Absolute path of the flow bundle of the agent. */
	bundlePath: string;
	/** Daemon directory (`<config>/flow`): the agent logs under its `logs` folder. */
	daemonDirectory: string;
	/** Copied into the agent environment when set: launchd gives an agent almost no PATH, and the daemon must find the same config folder. */
	environment: { PATH?: string | undefined; XDG_CONFIG_HOME?: string | undefined };
	/** Tells the user something that changed on their machine (printed and logged by the caller). */
	notify: (message: string) => void;
}

/**
 * The macOS daemon outside the graphical session. A daemon spawned from an ssh shell lives in the 'Background' launchd
 * session, where sbx cannot read the Docker credentials, so flow never spawns one there: it installs this user agent
 * (RunAtLoad, KeepAlive, so launchd runs it in the Aqua session and restarts it after any exit) and starts it.
 *
 * Every launchctl call of flow is in this class (verbs: managername, print, bootstrap, kickstart, bootout).
 */
export class MacLaunchAgent {
	constructor(private readonly deps: MacLaunchAgentDeps) {}

	get plistPath(): string {
		return path.posix.join(this.deps.homeDirectory, 'Library', 'LaunchAgents', `${LAUNCH_AGENT_LABEL}.plist`);
	}

	private get domain(): string {
		return `gui/${String(this.deps.uid)}`;
	}

	private get service(): string {
		return `${this.domain}/${LAUNCH_AGENT_LABEL}`;
	}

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

	/** Is the agent loaded in the graphical session of the user (`launchctl print gui/<uid>/<label>`)? */
	async isLoaded(): Promise<boolean> {
		const result = await this.deps.runLaunchctl(['print', this.service]);
		if (result.code === 0) {
			return true;
		}
		if (result.code !== null && LAUNCHCTL_SERVICE_NOT_FOUND_CODES.includes(result.code)) {
			return false;
		}
		throw this.failure(['print', this.service], result);
	}

	/** Is the daemon of THIS config folder kept alive by the agent: its plist exists, names this folder and is loaded. */
	async isSupervising(): Promise<boolean> {
		const plist = this.deps.fileSystem.read(this.plistPath);
		return plist !== null && this.configHomeOf(readLaunchAgentConfigHome(plist)) === this.ownConfigHome && (await this.isLoaded());
	}

	/**
	 * Writes the plist when missing or different (said loudly), then loads the agent when it is not loaded. Loading starts the
	 * daemon (RunAtLoad); `start()` then makes sure it runs when the agent was already loaded.
	 */
	async install(): Promise<void> {
		this.assertAccountHome('install');
		const wanted = this.buildPlist();
		const existing = this.deps.fileSystem.read(this.plistPath);
		if (existing !== null) {
			this.assertSameConfigHome(existing);
		}
		if (existing !== wanted) {
			this.deps.fileSystem.makeDirectory(path.posix.dirname(this.plistPath));
			this.deps.fileSystem.makeDirectory(this.logsDirectory);
			this.deps.fileSystem.write(this.plistPath, wanted);
			this.deps.notify(
				`flow ${existing === null ? 'created' : 'updated'} ${this.plistPath}: it keeps the flow daemon alive in your graphical session; remove it with \`${UNINSTALL_AGENT_COMMAND}\``
			);
			// An agent loaded from the old file keeps the old definition until it is unloaded.
			if (existing !== null && (await this.isLoaded())) {
				await this.bootout();
			}
		}
		if (await this.isLoaded()) {
			return;
		}
		const args = ['bootstrap', this.domain, this.plistPath];
		const result = await this.deps.runLaunchctl(args);
		if (result.code !== 0) {
			throw this.failure(args, result, 'bootstrap needs the graphical session of this Mac user to exist: log in on the Mac screen once');
		}
	}

	/** `launchctl kickstart gui/<uid>/<label>`: starts the agent's job from ssh; a no-op while it already runs. */
	async start(): Promise<void> {
		const args = ['kickstart', this.service];
		const result = await this.deps.runLaunchctl(args);
		if (result.code !== 0) {
			throw this.failure(args, result, `the agent is not loaded or the graphical session is gone: check with \`launchctl print ${this.service}\``);
		}
	}

	/** Unloads the agent (the daemon is stopped, launchd no longer restarts it). Returns false when it was not loaded. */
	async stopSupervision(): Promise<boolean> {
		if (!(await this.isSupervising())) {
			return false;
		}
		await this.bootout();
		return true;
	}

	/** `flow daemon uninstall-agent`: unloads the agent and deletes its plist. */
	async uninstall(): Promise<{ unloaded: boolean; plistRemoved: boolean }> {
		this.assertAccountHome('uninstall');
		const unloaded = (await this.isLoaded()) ? (await this.bootout(), true) : false;
		const plistRemoved = this.deps.fileSystem.remove(this.plistPath);
		return { unloaded, plistRemoved };
	}

	private get logsDirectory(): string {
		return path.posix.join(this.deps.daemonDirectory, 'logs');
	}

	private assertAccountHome(action: string): void {
		if (this.deps.homeDirectory !== this.deps.accountHomeDirectory) {
			throw new Error(
				`Refusing to ${action} the launchd agent ${LAUNCH_AGENT_LABEL}: HOME is ${this.deps.homeDirectory} but the account home is ${this.deps.accountHomeDirectory}. The agent belongs to the account (launchd is shared by every HOME): run flow with the account's own HOME.`
			);
		}
	}

	private get ownConfigHome(): string {
		return this.configHomeOf(this.deps.environment.XDG_CONFIG_HOME);
	}

	/** The config folder an XDG_CONFIG_HOME value stands for; unset or empty is the account's default. */
	private configHomeOf(value: string | undefined): string {
		return path.posix.resolve(value || path.posix.join(this.deps.accountHomeDirectory, '.config'));
	}

	/** The account has ONE agent: repointing it to another config folder would replace the daemon everything else uses. */
	private assertSameConfigHome(plist: string): void {
		const installed = this.configHomeOf(readLaunchAgentConfigHome(plist));
		if (installed !== this.ownConfigHome) {
			throw new Error(
				`Refusing to change the launchd agent ${LAUNCH_AGENT_LABEL} (${this.plistPath}): it runs the daemon of the config folder ${installed}, this command uses ${this.ownConfigHome}. ` +
					`Unset XDG_CONFIG_HOME to use the installed daemon; to move the agent to this folder, run \`${UNINSTALL_AGENT_COMMAND}\` first.`
			);
		}
	}

	private async bootout(): Promise<void> {
		const args = ['bootout', this.service];
		const result = await this.deps.runLaunchctl(args);
		if (result.code !== 0) {
			throw this.failure(args, result, 'run it yourself, then retry');
		}
	}

	private buildPlist(): string {
		const environment: Record<string, string> = { FLOW_DAEMON_MODE: '1' };
		if (this.deps.environment.PATH !== undefined) {
			environment['PATH'] = this.deps.environment.PATH;
		}
		if (this.deps.environment.XDG_CONFIG_HOME !== undefined) {
			environment['XDG_CONFIG_HOME'] = this.deps.environment.XDG_CONFIG_HOME;
		}
		return buildLaunchAgentPlist({
			label: LAUNCH_AGENT_LABEL,
			programArguments: [this.deps.nodePath, this.deps.bundlePath],
			workingDirectory: this.deps.homeDirectory,
			environment,
			standardOutPath: path.posix.join(this.logsDirectory, 'launchd-agent.out.log'),
			standardErrorPath: path.posix.join(this.logsDirectory, 'launchd-agent.err.log'),
		});
	}

	private failure(args: string[], result: CommandResult, hint?: string): Error {
		const said = result.stderr.trim() || result.stdout.trim() || '(no output)';
		return new Error(
			`'launchctl ${args.join(' ')}' failed (exit ${String(result.code)}): ${said}.` +
				(hint === undefined ? '' : ` ${hint}.`) +
				` The flow daemon needs the launchd agent ${LAUNCH_AGENT_LABEL} (${this.plistPath}) on this Mac; \`${UNINSTALL_AGENT_COMMAND}\` removes it.`
		);
	}
}

/** The agent wired to the real `launchctl` and file system, for the flow bundle at `bundlePath`. */
export function createRealMacLaunchAgent(
	bundlePath: string,
	daemonDirectory: string,
	notify: (message: string) => void
): MacLaunchAgent {
	return new MacLaunchAgent({
		runLaunchctl: async args => {
			const result = await runCommand('launchctl', args);
			if (result.code === null) {
				throw new Error(`Cannot run 'launchctl ${args.join(' ')}': ${result.stderr}. launchctl is part of macOS: is this PATH restricted?`);
			}
			return result;
		},
		fileSystem: {
			read: file => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null),
			write: (file, content) => fs.writeFileSync(file, content),
			makeDirectory: directory => void fs.mkdirSync(directory, { recursive: true }),
			remove: file => {
				if (!fs.existsSync(file)) {
					return false;
				}
				fs.rmSync(file);
				return true;
			},
		},
		uid: process.getuid?.() ?? failNoUid(),
		homeDirectory: hostHomeDirectory(),
		accountHomeDirectory: os.userInfo().homedir,
		nodePath: process.execPath,
		bundlePath,
		daemonDirectory,
		environment: { PATH: process.env['PATH'], XDG_CONFIG_HOME: process.env['XDG_CONFIG_HOME'] },
		notify,
	});
}

/**
 * The agent for the running script: for commands that only unload, delete or ask about it, where the bundle path of the
 * plist does not matter (it is only written by `flow start`, which knows its resolved bundle).
 */
export function createRealMacLaunchAgentForCurrentScript(daemonDirectory: string, notify: (message: string) => void): MacLaunchAgent {
	const script = process.argv[1];
	if (script === undefined) {
		throw new Error('process.argv[1] is empty: cannot tell which flow bundle runs.');
	}
	return createRealMacLaunchAgent(script, daemonDirectory, notify);
}

function failNoUid(): never {
	throw new Error('process.getuid is unavailable: the flow launchd agent exists on macOS only.');
}
