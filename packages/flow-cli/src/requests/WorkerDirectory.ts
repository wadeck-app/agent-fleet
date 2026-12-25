import type { RequestInbox } from './RequestInbox.js';
import type { RequestLog } from './RequestWorkerLoop.js';
import { WorkerDocumentParser } from './WorkerDocumentParser.js';
import { PRESENCE_TOPIC, REGISTRATION_TOPIC, type WorkerPresence, type WorkerRegistration } from './WorkerDocuments.js';
import type { WorkerDirectoryStore, WorkerEntry } from './WorkerDirectoryStore.js';

export interface WorkerDirectoryOptions {
	/** Inbox of the `worker-registration` topic. */
	registrations: RequestInbox;
	/** Inbox of the `worker-presence` topic. */
	presences: RequestInbox;
	store: WorkerDirectoryStore;
	log: RequestLog;
}

/** What differs between the two document kinds. */
interface DocumentKind<T extends { machine: string }> {
	topic: string;
	parse(raw: string): T;
	/** When the document was made; the latest wins. */
	dateOf(document: T): string;
	keptDate(entry: WorkerEntry): string | undefined;
	keep(entry: WorkerEntry, document: T): void;
}

const REGISTRATION: DocumentKind<WorkerRegistration> = {
	topic: REGISTRATION_TOPIC,
	parse: raw => WorkerDocumentParser.registration(raw),
	dateOf: document => document.registeredAt,
	keptDate: entry => entry.registration?.registeredAt,
	keep: (entry, document) => {
		entry.registration = document;
	},
};

const PRESENCE: DocumentKind<WorkerPresence> = {
	topic: PRESENCE_TOPIC,
	parse: raw => WorkerDocumentParser.presence(raw),
	dateOf: document => document.at,
	keptDate: entry => entry.presence?.at,
	keep: (entry, document) => {
		entry.presence = document;
	},
};

/**
 * The coordinator's view of its workers (docs/flow-worker-directory.md): reads the worker documents, keeps the latest
 * registration and presence per machine. A document is acked only after it is saved (or after it is known to be useless:
 * malformed, or not newer than the one kept), so a crash re-reads it and a bad one never loops. Calls must not overlap.
 */
export class WorkerDirectory {
	constructor(private readonly options: WorkerDirectoryOptions) {}

	/**
	 * Reads both inboxes once.
	 * @returns how many documents changed the directory.
	 * @throws Error when an inbox cannot be read, the store cannot be written or an ack fails; the documents not acked are read again by the next call.
	 */
	async ingest(): Promise<number> {
		const registrations = await this.ingestKind(this.options.registrations, REGISTRATION);
		const presences = await this.ingestKind(this.options.presences, PRESENCE);
		return registrations + presences;
	}

	/** Every machine heard of, ordered by machine name. */
	async snapshot(): Promise<WorkerEntry[]> {
		return (await this.options.store.list()).sort((a, b) => a.machine.localeCompare(b.machine));
	}

	private async ingestKind<T extends { machine: string }>(inbox: RequestInbox, kind: DocumentKind<T>): Promise<number> {
		const { store, log } = this.options;
		let changed = 0;
		for (const message of await inbox.next()) {
			let document: T | undefined;
			try {
				document = kind.parse(message.raw);
			} catch (error) {
				log('error', `Rejected ${kind.topic} message ${message.handle} from ${message.peer}: ${error instanceof Error ? error.message : String(error)}. It is dropped; the worker sends a valid one at its next cycle.`);
			}
			if (document !== undefined) {
				const entry: WorkerEntry = (await store.get(document.machine)) ?? { machine: document.machine };
				const kept = kind.keptDate(entry);
				if (kept !== undefined && Date.parse(kept) >= Date.parse(kind.dateOf(document))) {
					log('info', `Ignored a ${kind.topic} of ${document.machine} dated ${kind.dateOf(document)}: the one kept is dated ${kept}.`);
				} else {
					kind.keep(entry, document);
					await store.put(entry);
					changed++;
				}
			}
			await inbox.ack(message.handle);
		}
		return changed;
	}
}
