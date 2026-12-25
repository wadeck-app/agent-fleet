import type { FlowResult } from './ResultDocument.js';

/** Where result documents go. Throws when the result could not be handed over (the loop retries). */
export interface ResultOutbox {
	send(result: FlowResult): Promise<void>;
}
