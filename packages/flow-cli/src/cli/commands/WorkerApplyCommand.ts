import type { Command } from 'commander';
import { getBareErrorMessage } from 'shared-common/utils/getBareErrorMessage';

// violations-suppress-start: ts/no-deep-relative no path alias configured for intra-package imports in flow-cli
import { flowConfigDir } from '../../config/FlowConfigDir.js';
import { FileWorkerDirectoryStore } from '../../requests/FileWorkerDirectoryStore.js';
import { type WorkerApplyRequest, type WorkerApplyResult, WORKER_APPLY_EXIT, WorkerRegistrationApplier } from '../../requests/WorkerRegistrationApplier.js';
// violations-suppress-end: ts/no-deep-relative
import { readStandardInput } from './StandardInput';
import { report } from './WorkerReport';

/** Applies one replicated worker command to the worker directory of this machine's flow config directory. */
export type WorkerApply = (request: WorkerApplyRequest) => Promise<WorkerApplyResult>;

/** The real applier: `<flow config dir>/worker-directory`. */
export function workerApplyOn(configDir: string): WorkerApply {
	const applier = new WorkerRegistrationApplier(new FileWorkerDirectoryStore(FileWorkerDirectoryStore.defaultDirectory(configDir)));
	return request => applier.apply(request);
}

interface WorkerApplyOptions {
	machine?: string;
	at?: string;
	schema?: string;
	entry?: string;
	by?: string;
	stdin?: boolean;
}

/**
 * `flow worker apply register|unregister` -- the pure applier of the worker directory (docs/flow-distribute.md). It knows no transport:
 * every value is a flag, the registration is the stdin body, nothing is read from a clock or an environment variable.
 *
 * @exits 0 done or nothing to do; 1 failed (store unreadable or unwritable, stdin unreadable); 3 refused (bad flag or body, the same
 *        verdict on every machine); 4 unsupported --schema (update flow).
 */
export function registerWorkerApplyCommand(
	worker: Command,
	getConfigDir: () => string = flowConfigDir,
	readStdin: () => string = readStandardInput
): void {
	worker
		.command('apply')
		.description('Apply a replicated worker command to the worker directory: register (JSON on stdin) or unregister (see docs/flow-distribute.md)')
		.argument('[operation]', 'register | unregister')
		.option('--machine <name>', 'The worker machine')
		.option('--at <iso>', 'ISO 8601 UTC date of the entry (the registration date; never read from a clock)')
		.option('--schema <n>', 'Apply format of the command (current: 1)')
		.option('--entry <id>', 'Id of the entry, the same on every machine')
		.option('--by <id>', 'Identity of the proposer (letters, digits, ".", "_", "-"); the first register of a name binds it to this identity')
		.option('--stdin', 'Read the registration from stdin (register only)')
		.action(async (operation: string | undefined, options: WorkerApplyOptions) => {
			let body: string | undefined;
			if (options.stdin === true) {
				try {
					body = readStdin();
				} catch (err) {
					report('[fail]', getBareErrorMessage(err));
					process.exit(WORKER_APPLY_EXIT.failed);
				}
			}
			const result = await workerApplyOn(getConfigDir())({
				operation: operation ?? '',
				machine: options.machine,
				at: options.at,
				schema: options.schema,
				entry: options.entry,
				by: options.by,
				body,
			});
			if (result.exitCode === WORKER_APPLY_EXIT.done) {
				console.log(`[ok] ${result.message}`);
				return;
			}
			report('[fail]', result.message);
			process.exit(result.exitCode);
		});
}
