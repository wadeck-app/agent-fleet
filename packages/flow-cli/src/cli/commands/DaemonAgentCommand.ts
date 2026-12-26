import type { Command } from 'commander';

// violations-suppress-start: ts/no-deep-relative no path alias configured for intra-package imports in flow-cli
import { flowConfigDir } from '../../config/FlowConfigDir.js';
import { LAUNCH_AGENT_LABEL, type MacLaunchAgent, createRealMacLaunchAgentForCurrentScript } from '../../daemon/MacLaunchAgent.js';
import { describeCliFailure } from './CliFailureText';
import { daemonLogHint } from './DaemonContactFailure';

// violations-suppress-end: ts/no-deep-relative

/**
 * `flow daemon uninstall-agent`: unloads the launchd agent that `flow start` installs outside the graphical session of a Mac
 * (this stops the daemon it keeps alive) and deletes its plist.
 *
 * @exits 1 on any platform but macOS, or when launchctl fails; the cause and the command to run by hand are printed.
 */
export async function runUninstallAgentCommand(
	agent: Pick<MacLaunchAgent, 'uninstall' | 'plistPath'> | null,
	write: (text: string) => void = text => process.stdout.write(text)
): Promise<void> {
	if (agent === null) {
		process.stderr.write(
			`[fail] The launchd agent ${LAUNCH_AGENT_LABEL} exists on macOS only: there is nothing to uninstall on this platform.\n`
		);
		process.exit(1);
	}
	try {
		const { unloaded, plistRemoved } = await agent.uninstall();
		write(
			`[ok] launchd agent ${LAUNCH_AGENT_LABEL}: ${unloaded ? 'unloaded (the daemon it kept alive is stopped)' : 'was not loaded'}, ${plistRemoved ? `deleted ${agent.plistPath}` : `${agent.plistPath} did not exist`}\n`
		);
	} catch (err) {
		// violations-suppress: security/no-raw-err-in-cli describeCliFailure prints the message only (stack under FLOW_DEBUG=1), followed by where to look
		process.stderr.write(`[fail] Could not uninstall the launchd agent: ${describeCliFailure(err)}\n${daemonLogHint()}\n`);
		process.exit(1);
	}
}

/** `flow daemon <subcommand>`: operations on how the daemon is kept running. */
export function registerDaemonAgentCommand(program: Command): void {
	program
		.command('daemon')
		.description('Manage how the flow daemon is kept running')
		.command('uninstall-agent')
		.description(`macOS: unload and delete the launchd agent ${LAUNCH_AGENT_LABEL} that flow start installs outside the graphical session`)
		.action(async () => {
			const agent =
				process.platform === 'darwin'
					? createRealMacLaunchAgentForCurrentScript(flowConfigDir(), message => process.stderr.write(`[flow] ${message}\n`))
					: null;
			await runUninstallAgentCommand(agent);
		});
}
