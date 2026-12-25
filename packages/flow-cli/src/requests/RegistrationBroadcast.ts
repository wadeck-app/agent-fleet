import type { WorkerRegistration } from './WorkerDocuments.js';

export interface BroadcastOutcome {
	/** True when every peer that can be reached from here has the registration; false means a later call has work to do. */
	complete: boolean;
}

/**
 * Makes a registration known to every peer of this machine. The implementation owns the peers, the per-peer failures and
 * what each peer already received; a call must be safe to repeat. Rejects when the peers cannot be listed.
 */
export interface RegistrationBroadcast {
	send(registration: WorkerRegistration): Promise<BroadcastOutcome>;
}
