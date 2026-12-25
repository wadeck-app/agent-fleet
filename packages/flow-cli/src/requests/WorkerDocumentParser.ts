import type { WorkerFlow, WorkerPresence, WorkerRegistration } from './WorkerDocuments.js';

/** Reads the raw v1 worker documents of a coordinator inbox. Every failure is an Error whose message is the reason to log. */
export class WorkerDocumentParser {
	/** @throws Error naming the first thing wrong with the document. */
	static registration(raw: string): WorkerRegistration {
		const document = WorkerDocumentParser.object(raw, 'worker-registration');
		const flows = document.flows;
		if (!Array.isArray(flows)) {
			throw new Error('"flows" must be an array');
		}
		const parsedFlows: WorkerFlow[] = flows.map((item: unknown, index) => {
			const { flow, project } = (item ?? {}) as Record<string, unknown>;
			if (typeof flow !== 'string' || flow === '' || typeof project !== 'string' || project === '') {
				throw new Error(`"flows[${String(index)}]" must have a non-empty string "flow" and "project"`);
			}
			return { flow, project };
		});
		const capacity = document.capacity;
		if (typeof capacity !== 'number' || !Number.isInteger(capacity) || capacity < 1) {
			throw new Error(`"capacity" must be a whole number of at least 1, got ${JSON.stringify(capacity)}`);
		}
		if (typeof document.version !== 'string' || document.version === '') {
			throw new Error('"version" must be a non-empty string');
		}
		return {
			v: 1,
			kind: 'worker-registration',
			machine: WorkerDocumentParser.machine(document),
			version: document.version,
			capacity,
			flows: parsedFlows,
			registeredAt: WorkerDocumentParser.date(document, 'registeredAt'),
		};
	}

	/** @throws Error naming the first thing wrong with the document. */
	static presence(raw: string): WorkerPresence {
		const document = WorkerDocumentParser.object(raw, 'worker-presence');
		const freeSlots = document.freeSlots;
		if (typeof freeSlots !== 'number' || !Number.isInteger(freeSlots) || freeSlots < 0) {
			throw new Error(`"freeSlots" must be a whole number of at least 0, got ${JSON.stringify(freeSlots)}`);
		}
		const running = document.running;
		if (!Array.isArray(running) || running.some(id => typeof id !== 'string' || id === '')) {
			throw new Error('"running" must be an array of non-empty request ids');
		}
		return {
			v: 1,
			kind: 'worker-presence',
			machine: WorkerDocumentParser.machine(document),
			at: WorkerDocumentParser.date(document, 'at'),
			freeSlots,
			running: running as string[],
		};
	}

	private static object(raw: string, kind: string): Record<string, unknown> {
		let value: unknown;
		try {
			value = JSON.parse(raw);
		} catch (error) {
			throw new Error(`not valid JSON (${String(error)})`);
		}
		if (value === null || typeof value !== 'object' || Array.isArray(value)) {
			throw new Error('not a JSON object');
		}
		const document = value as Record<string, unknown>;
		if (document.v !== 1) {
			throw new Error(`"v" must be 1, got ${JSON.stringify(document.v)} (a newer flow-cli may have sent it)`);
		}
		if (document.kind !== kind) {
			throw new Error(`"kind" must be "${kind}", got ${JSON.stringify(document.kind)}`);
		}
		return document;
	}

	private static machine(document: Record<string, unknown>): string {
		const { machine } = document;
		if (typeof machine !== 'string' || machine.trim() === '') {
			throw new Error('"machine" must be a non-empty string');
		}
		return machine;
	}

	private static date(document: Record<string, unknown>, key: string): string {
		const value = document[key];
		if (typeof value !== 'string' || Number.isNaN(Date.parse(value))) {
			throw new Error(`"${key}" must be an ISO 8601 date, got ${JSON.stringify(value)}`);
		}
		return value;
	}
}
