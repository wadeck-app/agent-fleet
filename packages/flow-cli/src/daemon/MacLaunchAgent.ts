import { execFile } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

/** Outcome of one launchctl invocation; a non-zero exit is data, not an exception. */
export interface LaunchctlResult {
	code: number;
	stdout: string;
	stderr: string;
}

export interface MacLaunchAgentDeps {
	/** Runs `launchctl <args>`. Rejects only when launchctl cannot be run at all. */
	runLaunchctl: (args: string[]) => Promise<LaunchctlResult>;
	readFile: (file: string) => string | null;
	/** Atomic write (temp file + rename) with the given mode. */
	writeFileAtomic: (file: string, content: string, mode: number) => void;
	removeFile: (file: string) => void;
	makeDirectory: (dir: string) => void;
	uid: number;
	homeDir: string;
	/** Absolute path of the node executable the agent runs. */
	nodePath: string;
	/** Absolute path of the flow bundle the agent runs. */
	bundlePath: string;
	/** PATH of the caller, captured at install: launchd gives agents a minimal one. */
	pathEnv: string;
	/** Directory receiving the agent stdout/stderr. */
	logsDir: string;
}

export const MAC_LAUNCH_AGENT_LABEL = 'app.flow.daemon';

const DOMAIN_MISSING = /domain does not exist|could not find domain|no such domain/i;

function escapeXml(value: string): string {
	return value
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;')
		.replace(/'/g, '&apos;');
}

/**
 * A per-user LaunchAgent that starts the flow daemon in the graphical (Aqua) launchd session.
 *
 * Why: a daemon spawned from an ssh shell lives in the 'Background' session, where sbx cannot read the Docker
 * credentials. `launchctl bootstrap gui/<uid>` + `kickstart` typed over ssh run the program in Aqua. No root needed.
 */
export class MacLaunchAgent {
	constructor(private readonly deps: MacLaunchAgentDeps) {}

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

	plistPath(): string {
		return path.join(this.deps.homeDir, 'Library', 'LaunchAgents', `${MAC_LAUNCH_AGENT_LABEL}.plist`);
	}

	get domainTarget(): string {
		return `gui/${String(this.deps.uid)}`;
	}

	get serviceTarget(): string {
		return `${this.domainTarget}/${MAC_LAUNCH_AGENT_LABEL}`;
	}

	renderPlist(): string {
		const { nodePath, bundlePath, pathEnv, logsDir } = this.deps;
		const stdoutPath = path.join(logsDir, 'launchagent.stdout.log');
		const stderrPath = path.join(logsDir, 'launchagent.stderr.log');
		const s = (v: string): string => `<string>${escapeXml(v)}</string>`;
		return [
			'<?xml version="1.0" encoding="UTF-8"?>',
			'<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
			'<plist version="1.0">',
			'<dict>',
			`\t<key>Label</key>\n\t${s(MAC_LAUNCH_AGENT_LABEL)}`,
			`\t<key>ProgramArguments</key>\n\t<array>\n\t\t${s(nodePath)}\n\t\t${s(bundlePath)}\n\t</array>`,
			`\t<key>EnvironmentVariables</key>\n\t<dict>\n\t\t<key>FLOW_DAEMON_MODE</key>\n\t\t${s('1')}\n\t\t<key>PATH</key>\n\t\t${s(pathEnv)}\n\t</dict>`,
			'\t<key>RunAtLoad</key>\n\t<true/>',
			`\t<key>StandardOutPath</key>\n\t${s(stdoutPath)}`,
			`\t<key>StandardErrorPath</key>\n\t${s(stderrPath)}`,
			'</dict>',
			'</plist>',
			'',
		].join('\n');
	}

	/**
	 * Writes the plist when absent or different (then unloads the old definition) and loads it into the gui domain.
	 * "Already loaded" is fine. @throws with the launchctl stderr and the fix otherwise.
	 */
	async install(): Promise<void> {
		const file = this.plistPath();
		const content = this.renderPlist();
		const changed = this.deps.readFile(file) !== content;
		if (changed) {
			this.deps.makeDirectory(path.dirname(file));
			this.deps.makeDirectory(this.deps.logsDir);
			this.deps.writeFileAtomic(file, content, 0o644);
			// A loaded job keeps its old definition: unload it (failure = it was not loaded, nothing to do).
			await this.deps.runLaunchctl(['bootout', this.serviceTarget]);
		}
		const result = await this.deps.runLaunchctl(['bootstrap', this.domainTarget, file]);
		if (result.code === 0) {
			return;
		}
		const stderr = result.stderr.trim();
		if (DOMAIN_MISSING.test(stderr)) {
			throw this.domainMissingError('bootstrap', stderr);
		}
		// `launchctl bootstrap` of a loaded service fails with "5: Input/output error": ask launchd whether it is loaded.
		const loaded = await this.deps.runLaunchctl(['print', this.serviceTarget]);
		if (loaded.code === 0 || /already (loaded|bootstrapped)/i.test(stderr)) {
			return;
		}
		throw new Error(
			`'launchctl bootstrap ${this.domainTarget} ${file}' failed (exit ${String(result.code)}): ${stderr || '(no stderr)'}. ` +
				`Check that the file is a valid plist (plutil -lint "${file}"), or remove it and retry: rm "${file}"`
		);
	}

	/** Starts the agent now (no effect when its program is already running). @throws when launchctl refuses. */
	async kickstart(): Promise<void> {
		const result = await this.deps.runLaunchctl(['kickstart', this.serviceTarget]);
		if (result.code === 0) {
			return;
		}
		const stderr = result.stderr.trim();
		if (DOMAIN_MISSING.test(stderr)) {
			throw this.domainMissingError('kickstart', stderr);
		}
		throw new Error(
			`'launchctl kickstart ${this.serviceTarget}' failed (exit ${String(result.code)}): ${stderr || '(no stderr)'}. ` +
				`Check the agent state: launchctl print ${this.serviceTarget}`
		);
	}

	/** Unloads the agent (failure = not loaded) and removes its plist. */
	async uninstall(): Promise<void> {
		await this.deps.runLaunchctl(['bootout', this.serviceTarget]);
		this.deps.removeFile(this.plistPath());
	}

	private domainMissingError(step: string, stderr: string): Error {
		return new Error(
			`Cannot start the flow daemon in the graphical session: launchd domain ${this.domainTarget} does not exist ` +
				`(launchctl ${step}: ${stderr}). Nobody is logged in on this Mac's screen for user ${String(this.deps.uid)}. ` +
				`Log in once on the Mac's screen; the flow daemon agent (${this.plistPath()}) then starts at every login. ` +
				`The daemon is NOT started in the ssh 'Background' session because sbx cannot use the Docker credentials there.`
		);
	}
}

function runLaunchctlReal(args: string[]): Promise<LaunchctlResult> {
	return new Promise((resolve, reject) => {
		execFile('launchctl', args, { encoding: 'utf8' }, (error, stdout, stderr) => {
			if (error === null) {
				resolve({ code: 0, stdout, stderr });
			} else if (typeof error.code === 'number') {
				resolve({ code: error.code, stdout, stderr });
			} else {
				reject(new Error(`Cannot run 'launchctl ${args.join(' ')}': ${error.message}`));
			}
		});
	});
}

/** The agent wired to the real launchctl, file system and process, for the flow bundle at `bundlePath`. */
export function createRealMacLaunchAgent(bundlePath: string, logsDir: string): MacLaunchAgent {
	if (typeof process.getuid !== 'function') {
		throw new Error('MacLaunchAgent needs process.getuid(), which is not available on this platform.');
	}
	const pathEnv = process.env['PATH'];
	if (pathEnv === undefined || pathEnv === '') {
		throw new Error('PATH is empty: the flow daemon LaunchAgent would not find node, sbx or docker. Set PATH and retry.');
	}
	return new MacLaunchAgent({
		runLaunchctl: runLaunchctlReal,
		readFile: file => {
			try {
				return fs.readFileSync(file, 'utf8');
			} catch (error) {
				if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
					return null;
				}
				throw error;
			}
		},
		writeFileAtomic: (file, content, mode) => {
			const temp = `${file}.${String(process.pid)}.tmp`;
			fs.writeFileSync(temp, content, { mode });
			fs.chmodSync(temp, mode);
			fs.renameSync(temp, file);
		},
		removeFile: file => fs.rmSync(file, { force: true }),
		makeDirectory: dir => fs.mkdirSync(dir, { recursive: true }),
		uid: process.getuid(),
		homeDir: os.homedir(),
		nodePath: process.execPath,
		bundlePath,
		pathEnv,
		logsDir,
	});
}
