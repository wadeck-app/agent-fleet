export const REGISTRATION_TOPIC = 'worker-registration';

export interface WorkerFlow {
	flow: string;
	project: string;
}

export interface WorkerRegistration {
	v: 1;
	kind: 'worker-registration';
	machine: string;
	version: string;
	flows: WorkerFlow[];
	registeredAt: string;
}

export interface RegistrationInput {
	machine: string;
	version: string;
	flows: WorkerFlow[];
	/** ISO 8601 UTC, from the caller's clock. */
	registeredAt: string;
}

/** Builds the v1 worker registration (docs/flow-worker-directory.md). Flows are sorted so equal content gives equal documents. */
export class WorkerDocuments {
	/** @throws Error when the machine name cannot make a valid document. */
	static registration(input: RegistrationInput): WorkerRegistration {
		if (input.machine.trim() === '') {
			throw new Error('The worker name is empty. Fix: set requests.workerName in config.yml.');
		}
		const flows = [...input.flows].sort((a, b) => a.project.localeCompare(b.project) || a.flow.localeCompare(b.flow));
		return { v: 1, kind: 'worker-registration', machine: input.machine, version: input.version, flows, registeredAt: input.registeredAt };
	}

	/** What makes two registrations "the same": everything but the date. */
	static registrationContent(registration: WorkerRegistration): string {
		const { registeredAt: _registeredAt, ...content } = registration;
		return JSON.stringify(content);
	}
}
