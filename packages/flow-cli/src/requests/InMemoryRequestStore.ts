import type { RequestRecord, RequestStore } from './RequestStore.js';

/** Test double of the store. `journal` receives `save:<state>` per write; `failNextPut` simulates a full disk. */
export class InMemoryRequestStore implements RequestStore {
	private readonly records = new Map<string, RequestRecord>();
	private putFailures = 0;

	constructor(private readonly journal?: string[]) {}

	failNextPut(count = 1): void {
		this.putFailures = count;
	}

	async get(requestId: string): Promise<RequestRecord | undefined> {
		const record = this.records.get(requestId);
		return record === undefined ? undefined : structuredClone(record);
	}

	async put(record: RequestRecord): Promise<void> {
		if (this.putFailures > 0) {
			this.putFailures--;
			throw new Error('store write failed (simulated)');
		}
		this.journal?.push(`save:${record.state}`);
		this.records.set(record.request.requestId, structuredClone(record));
	}

	async list(): Promise<RequestRecord[]> {
		return [...this.records.values()].map(record => structuredClone(record));
	}
}
