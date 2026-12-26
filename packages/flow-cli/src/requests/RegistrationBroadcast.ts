import type { WorkerRegistration } from './WorkerDocuments.js';

export interface BroadcastOutcome {
	/** True when the registration is in the replicated log (or was already); false means a later call has work to do. */
	complete: boolean;
}

/**
 * Makes a registration known to every machine of the network. The implementation owns the transport and what it already proposed;
 * a call must be safe to repeat. Rejects, with the cause and a fix, when the registration could not be handed over.
 */
export interface RegistrationBroadcast {
	send(registration: WorkerRegistration): Promise<BroadcastOutcome>;
	/** Takes this machine out of the directories (daemon stop). Best effort: the caller logs a failure and goes on. */
	withdraw(machine: string): Promise<void>;
}
