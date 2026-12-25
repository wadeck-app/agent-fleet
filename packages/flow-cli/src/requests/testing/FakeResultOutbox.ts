import type { FlowResult } from '../ResultDocument.js';
import type { ResultOutbox } from '../ResultOutbox.js';

/** Fake outbox. `journal` receives `send:<requestId>:<status>` for each successful send. */
export class FakeResultOutbox implements ResultOutbox {
	readonly sent: FlowResult[] = [];
	private failures = 0;

	constructor(private readonly journal?: string[]) {}

	failNext(count = 1): void {
		this.failures = count;
	}

	async send(result: FlowResult): Promise<void> {
		if (this.failures > 0) {
			this.failures--;
			throw new Error('outbox unreachable (simulated)');
		}
		this.journal?.push(`send:${result.requestId}:${result.status}`);
		this.sent.push(structuredClone(result));
	}
}
