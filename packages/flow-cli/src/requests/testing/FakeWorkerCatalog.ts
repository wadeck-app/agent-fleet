import type { WorkerCatalog } from '../WorkerCatalog.js';
import type { WorkerFlow } from '../WorkerDocuments.js';

/** Fake catalog: `current` is what the next `flows()` returns; `failure` makes it reject. */
export class FakeWorkerCatalog implements WorkerCatalog {
	current: WorkerFlow[] = [];
	failure: Error | undefined;

	async flows(): Promise<WorkerFlow[]> {
		if (this.failure !== undefined) {
			throw this.failure;
		}
		return structuredClone(this.current);
	}
}
