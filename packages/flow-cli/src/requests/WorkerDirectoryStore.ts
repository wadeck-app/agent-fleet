import type { WorkerRegistration } from './WorkerDocuments.js';

/** What a machine knows of one worker: its latest registration, and the replicated entry that wrote it. */
export interface WorkerEntry {
	machine: string;
	registration: WorkerRegistration;
	/** The replicated entry (`--entry`) that wrote this registration. */
	entry?: string;
}

/** The mark an unregister leaves: a registration dated at or before `at` can no longer bring the machine back. */
export interface WorkerRemoval {
	machine: string;
	/** ISO 8601 UTC, the date of the unregister entry. */
	at: string;
	entry: string;
}

/** Durable home of the worker directory (docs/flow-worker-directory.md). Written only by `WorkerRegistrationApplier`. */
export interface WorkerDirectoryStore {
	get(machine: string): Promise<WorkerEntry | undefined>;
	put(entry: WorkerEntry): Promise<void>;
	list(): Promise<WorkerEntry[]>;
	/** The mark left by the last effective unregister of this machine. */
	getRemoval(machine: string): Promise<WorkerRemoval | undefined>;
	/** Deletes the registration of `removal.machine` (if any) and keeps the mark. */
	remove(removal: WorkerRemoval): Promise<void>;
}
