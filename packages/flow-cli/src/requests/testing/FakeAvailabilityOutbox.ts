import type { AvailabilityOutbox } from '../AvailabilityOutbox.js';

/** Fake outbox: records `{ coordinator, topic, document }` of every send; `failNext` makes the next sends reject. */
export class FakeAvailabilityOutbox implements AvailabilityOutbox {
	readonly sent: Array<{ coordinator: string; topic: string; document: Record<string, unknown> }> = [];
	private failures = 0;

	failNext(count = 1): void {
		this.failures = count;
	}

	async send(coordinator: string, topic: string, document: object): Promise<void> {
		if (this.failures > 0) {
			this.failures--;
			throw new Error('coordinator unreachable (simulated)');
		}
		this.sent.push({ coordinator, topic, document: structuredClone(document) as Record<string, unknown> });
	}
}
