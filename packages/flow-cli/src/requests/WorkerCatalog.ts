import type { WorkerFlow } from './WorkerDocuments.js';

/** The flows this machine can run, by project: what the registration announces. */
export interface WorkerCatalog {
	/** @throws Error naming the file or project that cannot be read: a partial list would hide flows from the coordinator. */
	flows(): Promise<WorkerFlow[]>;
}
