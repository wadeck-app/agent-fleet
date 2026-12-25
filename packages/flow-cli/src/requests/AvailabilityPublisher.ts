import type { RegistrationBroadcast } from './RegistrationBroadcast.js';
import type { RequestLog } from './RequestWorkerLoop.js';
import type { WorkerCatalog } from './WorkerCatalog.js';
import { WorkerDocuments } from './WorkerDocuments.js';

export interface AvailabilityPublisherOptions {
	broadcast: RegistrationBroadcast;
	catalog: WorkerCatalog;
	/** This machine, as known by `machine`. */
	workerName: string;
	version: string;
	now: () => Date;
	log: RequestLog;
}

/**
 * Tells the peers what this machine can run (`worker-registration`, docs/flow-worker-directory.md). The registration is
 * handed to the broadcast at every call: the broadcast sends only to the peers that lack the current content (so a peer joining later
 * is served by the next cycle); a call that fails is retried by the next one. Calls must not overlap (RequestLoopRunner guarantees it).
 */
export class AvailabilityPublisher {
	private sentContent: string | undefined;

	constructor(private readonly options: AvailabilityPublisherOptions) {}

	/** @throws Error when the flows cannot be read or the broadcast fails. */
	async publish(): Promise<void> {
		const registration = WorkerDocuments.registration({
			machine: this.options.workerName,
			version: this.options.version,
			flows: await this.options.catalog.flows(),
			registeredAt: this.options.now().toISOString(),
		});
		const content = WorkerDocuments.registrationContent(registration);
		await this.options.broadcast.send(registration);
		if (content !== this.sentContent) {
			this.options.log('info', `Registered ${String(registration.flows.length)} flow(s) of ${this.options.workerName} with the peers.`);
		}
		this.sentContent = content;
	}
}
