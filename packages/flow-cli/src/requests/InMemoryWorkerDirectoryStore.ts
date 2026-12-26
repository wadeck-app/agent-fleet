import type { WorkerDirectoryStore, WorkerEntry, WorkerRemoval } from './WorkerDirectoryStore.js';

/** Test double of the directory store. `failNextPut` simulates a full disk. */
export class InMemoryWorkerDirectoryStore implements WorkerDirectoryStore {
	private readonly entries = new Map<string, WorkerEntry>();
	private readonly removals = new Map<string, WorkerRemoval>();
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

	async getRemoval(machine: string): Promise<WorkerRemoval | undefined> {
		const removal = this.removals.get(machine);
		return removal === undefined ? undefined : structuredClone(removal);
	}

	async remove(removal: WorkerRemoval): Promise<void> {
		this.entries.delete(removal.machine);
		this.removals.set(removal.machine, structuredClone(removal));
	}

	/** Everything the store holds, for convergence checks. */
	snapshot(): { entries: WorkerEntry[]; removals: WorkerRemoval[] } {
		const byMachine = <T extends { machine: string }>(a: T, b: T): number => a.machine.localeCompare(b.machine);
		return {
			entries: [...this.entries.values()].sort(byMachine).map(entry => structuredClone(entry)),
			removals: [...this.removals.values()].sort(byMachine).map(removal => structuredClone(removal)),
		};
	}
}
