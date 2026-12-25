import type { WorkerDirectoryStore, WorkerEntry } from './WorkerDirectoryStore.js';

/** Test double of the directory store. `failNextPut` simulates a full disk. */
export class InMemoryWorkerDirectoryStore implements WorkerDirectoryStore {
	private readonly entries = new Map<string, WorkerEntry>();
	private putFailures = 0;

	failNextPut(count = 1): void {
		this.putFailures = count;
	}

	async get(machine: string): Promise<WorkerEntry | undefined> {
		const entry = this.entries.get(machine);
		return entry === undefined ? undefined : structuredClone(entry);
	}

	async put(entry: WorkerEntry): Promise<void> {
		if (this.putFailures > 0) {
			this.putFailures--;
			throw new Error('directory store write failed (simulated)');
		}
		this.entries.set(entry.machine, structuredClone(entry));
	}

	async list(): Promise<WorkerEntry[]> {
		return [...this.entries.values()].map(entry => structuredClone(entry));
	}
}
