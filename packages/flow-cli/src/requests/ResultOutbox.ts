import type { FlowResult } from './ResultDocument.js';

export interface OutgoingResult {
	/** Machine that sent the request. */
	peer: string;
	result: FlowResult;
}

/**
 * Where result documents go. Throws when the result could not be handed over (the loop retries).
 * Sending the same requestId again must be harmless (the transport deduplicates on it).
 */
export interface ResultOutbox {
	send(outgoing: OutgoingResult): Promise<void>;
}
