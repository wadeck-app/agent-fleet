import { hostHomeDirectory } from 'shared-common/utils/HostHomeDirectory';

import { hostFactsFor } from '../workspace/HostFacts';
import { runLeftover } from '../leftover/LeftoverMain';
import { PresenceDirectory } from '../leftover/PresenceDirectory';
import { SbxBinaryLocator } from '../sbx/SbxBinaryLocator';
import { SbxCliRuntime } from '../sbx/SbxCliRuntime';
import { SbxPrerequisiteCheck } from '../sbx/SbxPrerequisiteCheck';
import { SbxProcess } from '../sbx/SbxProcess';
import { WorkerCredentialFilter } from '../credentials/WorkerCredentialFilter';
import { WrapperLog } from '../common/WrapperLog';
import { HarnessConfigParser } from '../harness/HarnessConfig';
import { runExecWrapper } from './ExecMain';
import { WrapperPreflight } from './WrapperPreflight';

/**
 * The three things `wrapper.cjs` does (the sandbox plugin starts it, see plugin/plugin.config.js):
 * - `wrapper.cjs preflight <options>`: checks the options and this machine, runs nothing, exits 0 or fails with the fix;
 * - `wrapper.cjs leftover list | remove <name> [--force]`: the explicit command for leftover sandboxes (decision 26), exit code 0, 1 or 2;
 * - `wrapper.cjs <options>`: the exec wrapper itself (a worker for the daemon named by FLOW_DAEMON_WS_URL).
 * The options are the ones of HarnessConfigParser in both modes.
 */
export async function runWrapperEntry(argv: readonly string[], env: NodeJS.ProcessEnv): Promise<void> {
	if (argv[0] === 'leftover') {
		process.exitCode = await runLeftover(argv.slice(1), env);
		return;
	}
	if (argv[0] !== 'preflight') {
		await runExecWrapper(argv, env);
		return;
	}
	const config = new HarnessConfigParser('wrapper.cjs preflight').parse(
		argv.slice(1),
		env,
		PresenceDirectory.defaultPath(hostHomeDirectory())
	);
	const runtime = new SbxCliRuntime();
	const log = new WrapperLog('preflight', undefined);
	await new WrapperPreflight({
		prerequisites: () =>
			new SbxPrerequisiteCheck(
				runtime,
				{ acceptSshAgentForwarding: config.acceptSshAgentForwarding },
				hostFactsFor(env, message => log.warn(message))
			).run(),
		templateListing: async () => {
			const binary = new SbxBinaryLocator({
				binaryPath: undefined,
				env: WorkerCredentialFilter.apply(env),
				platform: process.platform,
				nodeExecutable: process.execPath,
			}).locate();
			const result = await new SbxProcess().run({
				binary,
				args: ['template', 'ls'],
				env: WorkerCredentialFilter.apply(env),
				timeoutMs: 60_000,
			});
			if (result.exitCode !== 0) {
				throw new Error(`sbx template ls exited with ${result.exitCode}: ${result.stderr.trim()}`);
			}
			return result.stdout;
		},
		log,
	}).run(config);
}
