import type { WorkerEntry } from './WorkerDirectoryStore.js';

export type WorkerSelection =
	/** `asleep`: the worker is registered but not online, the caller asks machine to wake it. */
	| { kind: 'worker'; worker: string; asleep: boolean }
	| { kind: 'pending'; reason: string };

export interface WorkerSelectionInput {
	directory: WorkerEntry[];
	flow: string;
	project: string;
	/** Machines that are online now (`PeerOnlineState`). */
	online: ReadonlySet<string>;
	/** Workers that did not answer this request: skipped until the caller lifts the exclusion. */
	excluded: ReadonlySet<string>;
}

/** The selection rule of docs/flow-worker-directory.md, pure: same inputs, same answer. */
export class WorkerSelector {
	static select(input: WorkerSelectionInput): WorkerSelection {
		const { flow, project, online, excluded } = input;
		const candidates = input.directory.filter(entry => entry.registration.flows.some(item => item.flow === flow && item.project === project));
		if (candidates.length === 0) {
			return { kind: 'pending', reason: `no registered worker can run ${flow} in ${project}` };
		}
		const asked = candidates.filter(entry => !excluded.has(entry.machine)).sort((a, b) => a.machine.localeCompare(b.machine));
		if (asked.length === 0) {
			return { kind: 'pending', reason: `every registered worker for ${flow} was asked and did not answer` };
		}
		const onlineWorker = asked.find(entry => online.has(entry.machine));
		if (onlineWorker !== undefined) {
			return { kind: 'worker', worker: onlineWorker.machine, asleep: false };
		}
		return { kind: 'worker', worker: asked[0].machine, asleep: true };
	}
}
