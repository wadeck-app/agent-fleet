import { isReleaseVersion } from '@wadeck-app/shared-cli/ReleaseVersion';
import { readPortFile } from '@wadeck-app/singleton-daemon-kit';
import { createRemoteDaemonClient } from 'flow-core';
import * as fs from 'node:fs';
import * as http from 'node:http';
import * as path from 'node:path';

// violations-suppress-start: ts/no-deep-relative no path alias configured for intra-package imports in flow-cli
import { LAUNCH_AGENT_LABEL, type MacLaunchAgent, UNINSTALL_AGENT_COMMAND, createRealMacLaunchAgentForCurrentScript } from '../../daemon/MacLaunchAgent.js';
import { VERSION } from '../version.js';
import { describeCliFailure } from './CliFailureText';
import { daemonLogHint, isDaemonUnavailable } from './DaemonContactFailure';

// violations-suppress-end: ts/no-deep-relative

/** The launchd agent of this Mac, which `flow stop` and `flow status` ask about. */
export type DaemonSupervisor = Pick<MacLaunchAgent, 'isSupervising' | 'stopSupervision'>;

/** macOS only: the agent that `flow start` installs outside the graphical session. No other platform has a supervisor. */
function defaultSupervisor(daemonDir: string): DaemonSupervisor | null {
	if (process.platform !== 'darwin') {
		return null;
	}
	return createRealMacLaunchAgentForCurrentScript(daemonDir, message => process.stderr.write(`[flow] ${message}\n`));
}

function printNotRunningAndExit(): never {
	process.stdout.write('[fail] daemon not running\n');
	process.exit(2);
}

function failWithCause(what: string, err: unknown): never {
	// violations-suppress: security/no-raw-err-in-cli describeCliFailure prints the message only (stack under FLOW_DEBUG=1), followed by where to look
	process.stderr.write(`[fail] ${what}: ${describeCliFailure(err)}\n${daemonLogHint()}\n`);
	process.exit(1);
}

/** Unloads the agent when it supervises the daemon (said in one line); a launchctl failure is reported and exits 1, never ignored. */
async function unloadAgent(supervisor: DaemonSupervisor | null): Promise<void> {
	if (supervisor === null) {
		return;
	}
	try {
		if (await supervisor.stopSupervision()) {
			process.stdout.write(
				`[note] unloaded launchd agent ${LAUNCH_AGENT_LABEL} so it does not restart the daemon; flow start loads it again, and so does your next graphical login; remove it with \`${UNINSTALL_AGENT_COMMAND}\`\n`
			);
		}
	} catch (err) {
		failWithCause(`Could not unload the launchd agent ${LAUNCH_AGENT_LABEL}`, err);
	}
}

/**
 * `flow stop`: asks the running daemon to quit.
 *
 * @exits 2 when no daemon is serving (no port file, or one that refuses, resets or hangs up: it is already going).
 * @exits 1 when the daemon fails in another way; the cause is printed.
 *
 * When the launchd agent keeps the daemon alive (macOS), it is unloaded too: otherwise launchd restarts the daemon at once.
 */
export async function runStopCommand(
	daemonDir: string,
	supervisor: DaemonSupervisor | null = defaultSupervisor(daemonDir)
): Promise<void> {
	const portData = await readPortFile(daemonDir);
	const tokenPath = path.join(daemonDir, 'health_token');
	if (!portData || !fs.existsSync(tokenPath)) {
		await unloadAgent(supervisor);
		printNotRunningAndExit();
	}
	const token = fs.readFileSync(tokenPath, 'utf8').trim();
	try {
		await new Promise<void>((resolve, reject) => {
			const req = http.request(
				{
					hostname: '127.0.0.1',
					port: portData.port,
					method: 'POST',
					path: '/quit',
					headers: { Authorization: `Bearer ${token}` },
				},
				res => {
					res.resume();
					res.on('end', resolve);
				}
			);
			req.on('error', reject);
			req.end();
		});
	} catch (err) {
		if (isDaemonUnavailable(err)) {
			await unloadAgent(supervisor);
			printNotRunningAndExit();
		}
		failWithCause('Could not stop the daemon', err);
	}
	process.stdout.write('[ok] daemon stopped\n');
	await unloadAgent(supervisor);
}

/**
 * `flow status`: running state, version and pid. A daemon started before an update keeps running the old code (nothing restarts it):
 * when its version differs from the installed one (this CLI), a warning on stderr says so and names the restart; `--json` gains
 * `installedVersion` and `stale: true` in that case only.
 *
 * @exits 1 when the daemon fails in a way other than "not serving"; the cause is printed.
 */
export async function runStatusCommand(
	daemonDir: string,
	useJson: boolean,
	installedVersion: string = VERSION,
	supervisor: DaemonSupervisor | null = defaultSupervisor(daemonDir)
): Promise<void> {
	const client = createRemoteDaemonClient(daemonDir);

	let running: boolean;
	try {
		running = await client.isRunning();
	} catch (err) {
		if (!isDaemonUnavailable(err)) {
			failWithCause('Could not query the daemon', err);
		}
		running = false;
	}

	if (!running) {
		process.stdout.write(useJson ? JSON.stringify({ running: false }) + '\n' : '[flow] stopped\n');
		return;
	}

	let supervisedBy: string | null = null;
	try {
		supervisedBy = (await supervisor?.isSupervising()) === true ? `launchd agent ${LAUNCH_AGENT_LABEL}` : null;
	} catch (failure) {
		const reason = describeCliFailure(failure);
		process.stderr.write(`[warn] cannot tell whether the launchd agent supervises the daemon: ${reason}\n`);
	}
	try {
		const info = await client.version();
		// Dev builds have no CalVer version: nothing to compare.
		const stale =
			isReleaseVersion(info.version) && isReleaseVersion(installedVersion) && info.version !== installedVersion;
		process.stdout.write(
			useJson
				? JSON.stringify({
						running: true,
						version: info.version,
						pid: info.pid,
						...(supervisedBy === null ? {} : { supervisedBy }),
						...(stale ? { installedVersion, stale: true } : {}),
					}) + '\n'
				: `[flow] running  pid=${info.pid}  version=${info.version}${supervisedBy === null ? '' : `  supervised by ${supervisedBy}`}\n`
		);
		if (stale) {
			process.stderr.write(
				`[warn] The daemon runs ${info.version} but the installed flow is ${installedVersion}: the daemon still runs the old code, an update does not restart it.\n` +
					'       Restart it when no execution is running: flow stop, then flow start (flow history shows what is running).\n'
			);
		}
	} catch (err) {
		// violations-suppress: security/no-raw-err-in-cli describeCliFailure prints the message only (stack under FLOW_DEBUG=1)
		process.stderr.write(`[flow] version query failed: ${describeCliFailure(err)}\n`);
		process.stdout.write(
			useJson
				? JSON.stringify({ running: true, version: null, pid: null }) + '\n'
				: '[flow] running (version query failed)\n'
		);
	}
}

/**
 * `flow --pid`: prints the daemon pid.
 *
 * @exits 2 when no daemon is serving; @exits 1 for any other failure, with the cause.
 */
export async function printDaemonPid(daemonDir: string): Promise<void> {
	try {
		const info = await createRemoteDaemonClient(daemonDir).version();
		process.stdout.write(`pid=${info.pid}\n`);
	} catch (err) {
		if (isDaemonUnavailable(err)) {
			printNotRunningAndExit();
		}
		failWithCause('Could not query the daemon', err);
	}
}
