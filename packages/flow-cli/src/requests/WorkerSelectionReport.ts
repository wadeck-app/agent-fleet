import type { WorkerDirectoryStore } from './WorkerDirectoryStore.js';
import { type WorkerSelection, WorkerSelector } from './WorkerSelector.js';

export interface WorkerSelectionReportInput {
	store: WorkerDirectoryStore;
	flow: string;
	project: string;
	now: Date;
	/** `dispatch.presenceFreshnessSeconds`. */
	presenceFreshnessSeconds: number;
	excluded: ReadonlySet<string>;
}

/** What `flow worker select` prints (docs/flow-worker-directory.md): the selector result for the caller, as JSON or in words. */
export class WorkerSelectionReport {
	/**
	 * @throws Error when no machine is registered (nothing was ever received): a caller must not read "no worker" as "all busy".
	 */
	static async read(input: WorkerSelectionReportInput): Promise<WorkerSelection> {
		const directory = await input.store.list();
		if (!directory.some(entry => entry.registration !== undefined)) {
			throw new Error('no worker announced itself yet; check requests.coordinator on the workers, and that requests.collectWorkers is true on this machine (daemon restarted)');
		}
		return WorkerSelector.select({
			directory,
			flow: input.flow,
			project: input.project,
			now: input.now,
			presenceFreshnessSeconds: input.presenceFreshnessSeconds,
			excluded: input.excluded,
		});
	}

	/** `{"worker":"<name>","asleep":bool}` or `{"pending":true,"reason":"..."}`. */
	static json(selection: WorkerSelection): string {
		return JSON.stringify(selection.kind === 'worker' ? { worker: selection.worker, asleep: selection.asleep } : { pending: true, reason: selection.reason });
	}

	static text(selection: WorkerSelection): string {
		if (selection.kind === 'pending') {
			return `pending: ${selection.reason}`;
		}
		return selection.asleep
			? `worker: ${selection.worker} (asleep: ask machine to wake it before sending the request)`
			: `worker: ${selection.worker} (awake, free)`;
	}
}
