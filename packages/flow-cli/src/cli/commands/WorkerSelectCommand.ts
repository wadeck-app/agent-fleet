import type { Command } from 'commander';
import { getBareErrorMessage } from 'shared-common/utils/getBareErrorMessage';

import { flowConfigDir } from '#config/FlowConfigDir.js';
import { FileWorkerDirectoryStore } from '#requests/FileWorkerDirectoryStore.js';
import type { PeerOnlineState } from '#requests/PeerOnlineState.js';
import { WorkerSelectionReport } from '#requests/WorkerSelectionReport.js';
import { type ProcessRunner, NodeProcessRunner } from './NodeProcessRunner';
import { WorkerRequestTransport } from './WorkerRequestTransport';
import { report } from './WorkerReport';

interface WorkerSelectOptions {
	json?: boolean;
	exclude?: string[];
}

function usageError(message: string): never {
	report('[fail]', `${message} Usage: flow worker select <flow> <project> [--exclude <worker>]... [--json]`);
	process.exit(2);
}

/**
 * `flow worker select <flow> <project>` -- the interface a dispatcher calls to choose the machine for a request: the
 * selection rule of docs/flow-worker-directory.md applied to the directory filled by the replicated registrations (`flow worker apply`, docs/flow-distribute.md)
 * and to the online peers reported by the request transport of `requests.transport`.
 *
 * @exits 0 for a worker and for "pending" (a pending request is an answer, not a failure); 2 on a usage error; 1 when the
 *        directory is empty or cannot be read, or the transport cannot say who is online.
 */
export function registerWorkerSelectCommand(
	worker: Command,
	getConfigDir: () => string = flowConfigDir,
	getPeers?: () => PeerOnlineState,
	processRunner: ProcessRunner = new NodeProcessRunner()
): void {
	worker
		.command('select')
		.description('Choose the machine that should run a flow request, from the worker directory (see docs/flow-distribute.md)')
		.argument('[flow]', 'flow name')
		.argument('[project]', 'project name')
		.option('--exclude <worker>', 'Skip this machine (it did not answer); repeatable', (value: string, previous: string[] = []) => [...previous, value])
		.option('--json', 'Output {"worker":"<name>","asleep":bool} or {"pending":true,"reason":"..."}')
		.action(async (flow: string | undefined, project: string | undefined, options: WorkerSelectOptions) => {
			if (flow === undefined || flow.trim() === '' || project === undefined || project.trim() === '') {
				usageError('Both <flow> and <project> are required.');
			}
			const excluded = options.exclude ?? [];
			if (excluded.some(name => name.trim() === '')) {
				usageError('--exclude needs a machine name.');
			}
			try {
				const store = new FileWorkerDirectoryStore(FileWorkerDirectoryStore.defaultDirectory(getConfigDir()));
				// Injected peers (tests) replace the configured transport.
				const transport = getPeers === undefined ? await WorkerRequestTransport.open(getConfigDir(), processRunner, store) : undefined;
				const peers = transport?.onlineState ?? getPeers?.();
				if (peers === undefined) {
					throw new Error('No online state to select with. This is a bug in flow: please report it.');
				}
				const selection = await WorkerSelectionReport.read({
					store,
					peers,
					flow,
					project,
					excluded: new Set(excluded),
				});
				await transport?.dispose();
				console.log(options.json === true ? WorkerSelectionReport.json(selection) : WorkerSelectionReport.text(selection));
			} catch (err) {
				report('[fail]', getBareErrorMessage(err));
				process.exit(1);
			}
		});
}
