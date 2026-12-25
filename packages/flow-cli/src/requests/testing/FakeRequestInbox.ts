import type { InboxDocument, RequestInbox } from '../RequestInbox.js';

/** Fake inbox: documents stay until acked. `journal` receives `ack:<handle>`. */
export class FakeRequestInbox implements RequestInbox {
	readonly acked: string[] = [];
	private readonly pending: InboxDocument[] = [];

	constructor(private readonly journal?: string[]) {}

	push(handle: string, raw: string, peer = 'requester-mac'): void {
		this.pending.push({ handle, peer, raw });
	}

	async next(): Promise<InboxDocument[]> {
		return this.pending.filter(document => !this.acked.includes(document.handle));
	}

	async ack(handle: string): Promise<void> {
		this.journal?.push(`ack:${handle}`);
		this.acked.push(handle);
	}
}
