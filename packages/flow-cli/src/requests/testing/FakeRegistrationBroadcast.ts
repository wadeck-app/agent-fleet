import type { BroadcastOutcome, RegistrationBroadcast } from '../RegistrationBroadcast.js';
import type { WorkerRegistration } from '../WorkerDocuments.js';

/** Fake broadcast: records every registration; `complete` is what it answers; `failNext` makes the next calls reject. */
export class FakeRegistrationBroadcast implements RegistrationBroadcast {
	readonly sent: WorkerRegistration[] = [];
	complete = true;
	private failures = 0;

	failNext(count = 1): void {
		this.failures = count;
	}

	async send(registration: WorkerRegistration): Promise<BroadcastOutcome> {
		if (this.failures > 0) {
			this.failures--;
			throw new Error('peers unreadable (simulated)');
		}
		this.sent.push(structuredClone(registration));
		return { complete: this.complete };
	}
}
