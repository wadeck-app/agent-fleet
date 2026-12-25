import type { WorkerRegistration } from './WorkerDocuments.js';

/** What a machine knows of one worker: its latest registration. */
export interface WorkerEntry {
	machine: string;
	registration: WorkerRegistration;
}

/** Durable home of the worker directory (docs/flow-worker-directory.md). */
export interface WorkerDirectoryStore {
	get(machine: string): Promise<WorkerEntry | undefined>;
	put(entry: WorkerEntry): Promise<void>;
	list(): Promise<WorkerEntry[]>;
}
