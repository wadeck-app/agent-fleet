import type { WorkerPresence, WorkerRegistration } from './WorkerDocuments.js';

/** What the coordinator knows of one machine: the latest document of each kind (a presence can arrive before the registration). */
export interface WorkerEntry {
	machine: string;
	registration?: WorkerRegistration;
	presence?: WorkerPresence;
}

/** Durable home of the worker directory (docs/flow-worker-directory.md). */
export interface WorkerDirectoryStore {
	get(machine: string): Promise<WorkerEntry | undefined>;
	put(entry: WorkerEntry): Promise<void>;
	list(): Promise<WorkerEntry[]>;
}
