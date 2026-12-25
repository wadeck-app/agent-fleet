import type { WorkerEntry } from './WorkerDirectoryStore.js';

export type WorkerSelection =
	/** `asleep`: no fresh presence, the caller asks machine to wake it. */
	| { kind: 'worker'; worker: string; asleep: boolean }
	| { kind: 'pending'; reason: string };

export interface WorkerSelectionInput {
	directory: WorkerEntry[];
	flow: string;
	project: string;
	now: Date;
	/** `dispatch.presenceFreshnessSeconds`. */
	presenceFreshnessSeconds: number;
	/** Workers that did not answer this request: skipped until the caller lifts the exclusion. */
	excluded: ReadonlySet<string>;
}

/** The selection rule of docs/flow-worker-directory.md, pure: same inputs, same answer. */
export class WorkerSelector {
	static select(input: WorkerSelectionInput): WorkerSelection {
		const { flow, project, now, presenceFreshnessSeconds, excluded } = input;
		const candidates = input.directory.filter(
			entry => entry.registration?.flows.some(item => item.flow === flow && item.project === project) === true,
		);
		if (candidates.length === 0) {
			return { kind: 'pending', reason: `no registered worker can run ${flow} in ${project}` };
		}
		const asked = candidates.filter(entry => !excluded.has(entry.machine));
		if (asked.length === 0) {
			return { kind: 'pending', reason: `every registered worker for ${flow} was asked and did not answer` };
		}

		const awakeFree = asked
			.filter(entry => WorkerSelector.isAwake(entry, now, presenceFreshnessSeconds) && (entry.presence?.freeSlots ?? 0) > 0)
			.sort((a, b) => (b.presence?.freeSlots ?? 0) - (a.presence?.freeSlots ?? 0) || a.machine.localeCompare(b.machine));
		if (awakeFree.length > 0) {
			return { kind: 'worker', worker: awakeFree[0].machine, asleep: false };
		}

		const asleep = asked
			.filter(entry => !WorkerSelector.isAwake(entry, now, presenceFreshnessSeconds))
			.sort((a, b) => WorkerSelector.lastSeen(b) - WorkerSelector.lastSeen(a) || a.machine.localeCompare(b.machine));
		if (asleep.length > 0) {
			return { kind: 'worker', worker: asleep[0].machine, asleep: true };
		}

		return { kind: 'pending', reason: `every registered worker for ${flow} is busy` };
	}

	/** A presence no older than the freshness window. */
	static isAwake(entry: WorkerEntry, now: Date, presenceFreshnessSeconds: number): boolean {
		return entry.presence !== undefined && now.getTime() - Date.parse(entry.presence.at) <= presenceFreshnessSeconds * 1000;
	}

	/** Epoch ms of the latest sign of life: the later of the presence and the registration. */
	static lastSeen(entry: WorkerEntry): number {
		const dates = [entry.presence?.at, entry.registration?.registeredAt].filter((date): date is string => date !== undefined);
		if (dates.length === 0) {
			throw new Error(`The directory entry of ${entry.machine} has neither a registration nor a presence. Fix: delete it from the worker directory store.`);
		}
		return Math.max(...dates.map(date => Date.parse(date)));
	}
}
