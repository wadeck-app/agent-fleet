export interface InboxDocument {
	/** Transport handle used to ack; exists even when the document has no readable requestId. */
	handle: string;
	/** Machine that sent the document: the answer goes back to it. */
	peer: string;
	raw: string;
}

/** Where raw request documents arrive. The adapter owns the transport. */
export interface RequestInbox {
	/** Documents not yet acked (a document stays until acked). */
	next(): Promise<InboxDocument[]>;
	ack(handle: string): Promise<void>;
}
