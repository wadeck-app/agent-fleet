import type { AvailabilityOutbox } from './AvailabilityOutbox.js';
import type { RequestStore } from './RequestStore.js';
import type { RequestLog } from './RequestWorkerLoop.js';
import type { WorkerCatalog } from './WorkerCatalog.js';
import { PRESENCE_TOPIC, REGISTRATION_TOPIC, WorkerDocuments } from './WorkerDocuments.js';

export interface AvailabilityPublisherOptions {
	outbox: AvailabilityOutbox;
	catalog: WorkerCatalog;
	/** Source of the requests held: those not yet finished count against the capacity. */
	store: Pick<RequestStore, 'list'>;
	/** This machine, as known by `machine`. */
	workerName: string;
	/** The machine that dispatches requests and receives the worker documents. */
	coordinator: string;
	/** Run slots of this daemon (`queue.concurrency`). */
	capacity: number;
	version: string;
	now: () => Date;
	log: RequestLog;
}

/**
 * Tells the coordinator what this machine can run (`worker-registration`) and whether it is free (`worker-presence`), see
 * docs/flow-worker-directory.md. The registration is sent at the first call and whenever its content (flows, capacity,
 * version) changes; a send that fails is retried by the next call. The presence is sent at every call: it is only valid
 * for `dispatch.presenceFreshnessSeconds`, so it must keep coming. Calls must not overlap (RequestLoopRunner guarantees it).
 */
export class AvailabilityPublisher {
	private sentRegistration: string | undefined;

	constructor(private readonly options: AvailabilityPublisherOptions) {}

	/** @throws Error when a document cannot be read or sent; the registration failing skips the presence of this call. */
	async publish(): Promise<void> {
		const { outbox, coordinator, workerName, capacity } = this.options;
		const at = this.options.now().toISOString();

		const registration = WorkerDocuments.registration({
			machine: workerName,
			version: this.options.version,
			capacity,
			flows: await this.options.catalog.flows(),
			registeredAt: at,
		});
		const content = WorkerDocuments.registrationContent(registration);
		if (content !== this.sentRegistration) {
			await outbox.send(coordinator, REGISTRATION_TOPIC, registration);
			this.sentRegistration = content;
			this.options.log('info', `Registered ${String(registration.flows.length)} flow(s) of ${workerName} with ${coordinator}.`);
		}

		const held = (await this.options.store.list()).filter(record => record.state === 'received' || record.state === 'running');
		const presence = WorkerDocuments.presence({
			machine: workerName,
			at,
			capacity,
			running: held.map(record => record.request.requestId),
		});
		await outbox.send(coordinator, PRESENCE_TOPIC, presence);
	}
}
