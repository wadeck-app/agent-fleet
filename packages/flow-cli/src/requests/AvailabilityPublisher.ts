import { getBareErrorMessage } from 'shared-common/utils/getBareErrorMessage';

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
 * Tells the network what this machine can run (docs/flow-worker-directory.md). The registration is handed to the broadcast at every
 * call; the broadcast proposes it to the replicated log only when its content changed since the last accepted proposal, and a call
 * that fails is retried by the next one. Calls must not overlap (RequestLoopRunner guarantees it).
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
			this.options.log('info', `Registration of ${this.options.workerName} (${String(registration.flows.length)} flow(s)) is in the replicated log.`);
		}
		this.sentContent = content;
	}

	/** Takes this machine out of the directories: the daemon is stopping. Never throws: a failure is logged with its fix. */
	async withdraw(): Promise<void> {
		try {
			await this.options.broadcast.withdraw(this.options.workerName);
			this.sentContent = undefined;
			this.options.log('info', `Unregistered ${this.options.workerName} from the replicated worker directory.`);
		} catch (error) {
			this.options.log(
				'error',
				`Cannot unregister ${this.options.workerName} at stop: ${getBareErrorMessage(error)}. The directories keep listing it until the next registration or an unregister from this machine; it is not a problem for the request loop.`
			);
		}
	}
}
