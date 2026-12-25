import type { RequestInbox } from './RequestInbox.js';
import type { RequestLog } from './RequestWorkerLoop.js';
import { WorkerDocumentParser } from './WorkerDocumentParser.js';
import { REGISTRATION_TOPIC, type WorkerRegistration } from './WorkerDocuments.js';
import type { WorkerDirectoryStore, WorkerEntry } from './WorkerDirectoryStore.js';

export interface WorkerDirectoryOptions {
	/** Inbox of the `worker-registration` topic. */
	registrations: RequestInbox;
	store: WorkerDirectoryStore;
	log: RequestLog;
}

/**
 * The view of the workers of a machine that coordinates (docs/flow-worker-directory.md): reads the registrations, keeps the
 * latest per machine. A document is acked only after it is saved (or after it is known to be useless: malformed, or not
 * newer than the one kept), so a crash re-reads it and a bad one never loops. Calls must not overlap.
 */
export class WorkerDirectory {
	constructor(private readonly options: WorkerDirectoryOptions) {}

	/**
	 * Reads the inbox once.
	 * @returns how many registrations changed the directory.
	 * @throws Error when the inbox cannot be read, the store cannot be written or an ack fails; the documents not acked are read again by the next call.
	 */
	async ingest(): Promise<number> {
		const { registrations, store, log } = this.options;
		let changed = 0;
		for (const message of await registrations.next()) {
			let registration: WorkerRegistration | undefined;
			try {
				registration = WorkerDocumentParser.registration(message.raw);
			} catch (error) {
				log(
					'error',
					`Rejected ${REGISTRATION_TOPIC} message ${message.handle} from ${message.peer}: ${error instanceof Error ? error.message : String(error)}. It is dropped; the worker sends a valid one when its flows or version change.`,
				);
			}
			if (registration !== undefined) {
				const kept = (await store.get(registration.machine))?.registration.registeredAt;
				if (kept !== undefined && Date.parse(kept) >= Date.parse(registration.registeredAt)) {
					log('info', `Ignored a ${REGISTRATION_TOPIC} of ${registration.machine} dated ${registration.registeredAt}: the one kept is dated ${kept}.`);
				} else {
					await store.put({ machine: registration.machine, registration });
					changed++;
				}
			}
			await registrations.ack(message.handle);
		}
		return changed;
	}

	/** Every machine heard of, ordered by machine name. */
	async snapshot(): Promise<WorkerEntry[]> {
		return (await this.options.store.list()).sort((a, b) => a.machine.localeCompare(b.machine));
	}
}
