import type { Command } from 'commander';
import * as path from 'node:path';
import { normalizeError } from 'shared-common/utils/getErrorMessage';

// violations-suppress-start: ts/no-deep-relative no path alias configured for intra-package imports in flow-cli
import { FlowConfigLoader } from '../../config/FlowConfig.js';
import { flowConfigDir } from '../../config/FlowConfigDir.js';
import { FileWorkerDirectoryStore } from '../../requests/FileWorkerDirectoryStore.js';
import { WorkerSelectionReport } from '../../requests/WorkerSelectionReport.js';
// violations-suppress-end: ts/no-deep-relative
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
 * selection rule of docs/flow-worker-directory.md applied to the directory the daemon fills (`requests.collectWorkers`).
 *
 * @exits 0 for a worker and for "pending" (a pending request is an answer, not a failure); 2 on a usage error; 1 when the
 *        directory is empty or cannot be read.
 */
export function registerWorkerSelectCommand(worker: Command, getConfigDir: () => string = flowConfigDir, now: () => Date = () => new Date()): void {
	worker
		.command('select')
		.description('Choose the machine that should run a flow request, from the worker directory (see requests.collectWorkers)')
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
				const configDir = getConfigDir();
				const { presenceFreshnessSeconds } = FlowConfigLoader.load(path.join(configDir, 'config.yml')).dispatch;
				const selection = await WorkerSelectionReport.read({
					store: new FileWorkerDirectoryStore(FileWorkerDirectoryStore.defaultDirectory(configDir)),
					flow,
					project,
					now: now(),
					presenceFreshnessSeconds,
					excluded: new Set(excluded),
				});
				console.log(options.json === true ? WorkerSelectionReport.json(selection) : WorkerSelectionReport.text(selection));
			} catch (err) {
				report('[fail]', normalizeError(err).message);
				process.exit(1);
			}
		});
}
