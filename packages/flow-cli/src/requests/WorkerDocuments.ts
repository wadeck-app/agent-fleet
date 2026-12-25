export const REGISTRATION_TOPIC = 'worker-registration';
export const PRESENCE_TOPIC = 'worker-presence';

export interface WorkerFlow {
	flow: string;
	project: string;
}

export interface WorkerRegistration {
	v: 1;
	kind: 'worker-registration';
	machine: string;
	version: string;
	capacity: number;
	flows: WorkerFlow[];
	registeredAt: string;
}

export interface WorkerPresence {
	v: 1;
	kind: 'worker-presence';
	machine: string;
	at: string;
	freeSlots: number;
	running: string[];
}

export interface RegistrationInput {
	machine: string;
	version: string;
	capacity: number;
	flows: WorkerFlow[];
	/** ISO 8601 UTC, from the caller's clock. */
	registeredAt: string;
}

export interface PresenceInput {
	machine: string;
	at: string;
	capacity: number;
	/** Every request the machine holds (started or waiting for a slot). */
	running: string[];
}

/** Builds the v1 worker documents (docs/flow-worker-directory.md). Flows and running ids are sorted so equal content gives equal documents. */
export class WorkerDocuments {
	/** @throws Error when the machine name or the capacity cannot make a valid document. */
	static registration(input: RegistrationInput): WorkerRegistration {
		WorkerDocuments.assertMachine(input.machine);
		if (!Number.isInteger(input.capacity) || input.capacity < 1) {
			throw new Error(`Worker capacity must be a whole number of at least 1, got ${String(input.capacity)}. Fix: set queue.concurrency in config.yml.`);
		}
		const flows = [...input.flows].sort((a, b) => a.project.localeCompare(b.project) || a.flow.localeCompare(b.flow));
		return { v: 1, kind: 'worker-registration', machine: input.machine, version: input.version, capacity: input.capacity, flows, registeredAt: input.registeredAt };
	}

	/** `freeSlots` is the capacity minus the held requests, never below 0. */
	static presence(input: PresenceInput): WorkerPresence {
		WorkerDocuments.assertMachine(input.machine);
		return {
			v: 1,
			kind: 'worker-presence',
			machine: input.machine,
			at: input.at,
			freeSlots: Math.max(0, input.capacity - input.running.length),
			running: [...input.running].sort(),
		};
	}

	/** What makes two registrations "the same": everything but the date. */
	static registrationContent(registration: WorkerRegistration): string {
		const { registeredAt: _registeredAt, ...content } = registration;
		return JSON.stringify(content);
	}

	private static assertMachine(machine: string): void {
		if (machine.trim() === '') {
			throw new Error('The worker name is empty. Fix: set requests.workerName in config.yml.');
		}
	}
}
