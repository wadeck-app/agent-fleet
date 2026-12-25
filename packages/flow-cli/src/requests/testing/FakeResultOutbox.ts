import type { FlowResult } from '../ResultDocument.js';
import type { OutgoingResult, ResultOutbox } from '../ResultOutbox.js';

/** Fake outbox. `journal` receives `send:<requestId>:<status>` for each successful send; `peers` lists the targets in order. */
export class FakeResultOutbox implements ResultOutbox {
	readonly sent: FlowResult[] = [];
	readonly peers: string[] = [];
	private failures = 0;

	constructor(private readonly journal?: string[]) {}

	failNext(count = 1): void {
		this.failures = count;
	}

	async send({ peer, result }: OutgoingResult): Promise<void> {
		if (this.failures > 0) {
			this.failures--;
			throw new Error('outbox unreachable (simulated)');
		}
		this.journal?.push(`send:${result.requestId}:${result.status}`);
		this.sent.push(structuredClone(result));
		this.peers.push(peer);
	}
}
