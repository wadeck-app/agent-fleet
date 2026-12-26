import type { BroadcastOutcome, RegistrationBroadcast } from '../RegistrationBroadcast.js';
import type { WorkerRegistration } from '../WorkerDocuments.js';

/** Fake broadcast: records every registration and withdrawal; `complete` is what it answers; `failNext` makes the next sends reject. */
export class FakeRegistrationBroadcast implements RegistrationBroadcast {
	readonly sent: WorkerRegistration[] = [];
	readonly withdrawn: string[] = [];
	complete = true;
	withdrawFailure: Error | undefined;
	private failures = 0;

	failNext(count = 1): void {
		this.failures = count;
	}

	async send(registration: WorkerRegistration): Promise<BroadcastOutcome> {
		if (this.failures > 0) {
			this.failures--;
			throw new Error('machine distribute unreachable (simulated)');
		}
		this.sent.push(structuredClone(registration));
		return { complete: this.complete };
	}

	async withdraw(machine: string): Promise<void> {
		if (this.withdrawFailure !== undefined) {
			throw this.withdrawFailure;
		}
		this.withdrawn.push(machine);
	}
}
