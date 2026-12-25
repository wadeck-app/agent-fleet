import { describe, expect, it } from 'vitest';

import { WorkerDocuments } from './WorkerDocuments.js';

describe('WorkerDocuments', () => {
	const registrationInput = {
		machine: 'mac-m2',
		version: '2026.12.25-1275-729aef3a',
		flows: [
			{ flow: 'b', project: 'p2' },
			{ flow: 'z', project: 'p1' },
			{ flow: 'a', project: 'p1' },
		],
		registeredAt: '2026-12-25T11:00:00Z',
	};

	it('builds a registration with the flows sorted by project then flow', () => {
		expect(WorkerDocuments.registration(registrationInput)).toEqual({
			v: 1,
			kind: 'worker-registration',
			machine: 'mac-m2',
			version: '2026.12.25-1275-729aef3a',
			flows: [
				{ flow: 'a', project: 'p1' },
				{ flow: 'z', project: 'p1' },
				{ flow: 'b', project: 'p2' },
			],
			registeredAt: '2026-12-25T11:00:00Z',
		});
	});

	it('gives the same content for the same flows in any order, whatever the date', () => {
		const first = WorkerDocuments.registration(registrationInput);
		const second = WorkerDocuments.registration({ ...registrationInput, flows: [...registrationInput.flows].reverse(), registeredAt: '2027-01-01T00:00:00Z' });
		expect(WorkerDocuments.registrationContent(second)).toBe(WorkerDocuments.registrationContent(first));
	});

	it('changes the content when a flow is added or the version changes', () => {
		const first = WorkerDocuments.registration(registrationInput);
		const added = WorkerDocuments.registration({ ...registrationInput, flows: [...registrationInput.flows, { flow: 'c', project: 'p3' }] });
		const upgraded = WorkerDocuments.registration({ ...registrationInput, version: '2027.1.1-1-abcdef12' });
		expect(WorkerDocuments.registrationContent(added)).not.toBe(WorkerDocuments.registrationContent(first));
		expect(WorkerDocuments.registrationContent(upgraded)).not.toBe(WorkerDocuments.registrationContent(first));
	});

	it('refuses an empty machine name', () => {
		expect(() => WorkerDocuments.registration({ ...registrationInput, machine: ' ' })).toThrow('Fix: set requests.workerName');
	});
});
