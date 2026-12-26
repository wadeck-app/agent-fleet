import { onlineNames, type PeerOnlineState } from './PeerOnlineState.js';
import type { WorkerDirectoryStore } from './WorkerDirectoryStore.js';
import { type WorkerSelection, WorkerSelector } from './WorkerSelector.js';

export interface WorkerSelectionReportInput {
	store: WorkerDirectoryStore;
	peers: PeerOnlineState;
	flow: string;
	project: string;
	excluded: ReadonlySet<string>;
}

/** What `flow worker select` prints (docs/flow-worker-directory.md): the selector result for the caller, as JSON or in words. */
export class WorkerSelectionReport {
	/**
	 * @throws Error when no machine is registered (nothing was ever received: a caller must not read that as "no worker can run it"),
	 *         or when `machine` cannot tell which peers are online.
	 */
	static async read(input: WorkerSelectionReportInput): Promise<WorkerSelection> {
		const directory = await input.store.list();
		if (directory.length === 0) {
			throw new Error('no worker is registered yet; check that requests.enabled is true on the workers and that the alias and the allow-set of "flow distribute" are signed on every machine (flow distribute check, docs/flow-distribute.md)');
		}
		return WorkerSelector.select({
			directory,
			flow: input.flow,
			project: input.project,
			online: onlineNames(await input.peers.peers()),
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
			: `worker: ${selection.worker} (online)`;
	}
}
