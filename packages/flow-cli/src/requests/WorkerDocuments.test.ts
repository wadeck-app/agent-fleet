import { describe, expect, it } from 'vitest';

import { WorkerDocuments } from './WorkerDocuments.js';

describe('WorkerDocuments', () => {
	const registrationInput = {
		machine: 'mac-m2',
		version: '2026.12.25-1275-729aef3a',
		capacity: 2,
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
			capacity: 2,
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

	it('changes the content when a flow is added', () => {
		const first = WorkerDocuments.registration(registrationInput);
		const second = WorkerDocuments.registration({ ...registrationInput, flows: [...registrationInput.flows, { flow: 'c', project: 'p3' }] });
		expect(WorkerDocuments.registrationContent(second)).not.toBe(WorkerDocuments.registrationContent(first));
	});

	it.each([0, -1, 1.5, Number.NaN])('refuses a capacity of %s, naming the key to fix', capacity => {
		expect(() => WorkerDocuments.registration({ ...registrationInput, capacity })).toThrow('Fix: set queue.concurrency');
	});

	it('refuses an empty machine name', () => {
		expect(() => WorkerDocuments.registration({ ...registrationInput, machine: ' ' })).toThrow('Fix: set requests.workerName');
		expect(() => WorkerDocuments.presence({ machine: '', at: 'x', capacity: 1, running: [] })).toThrow('Fix: set requests.workerName');
	});

	it('builds a presence with the free slots and the sorted running ids', () => {
		expect(WorkerDocuments.presence({ machine: 'mac-m2', at: '2026-12-25T11:20:00Z', capacity: 3, running: ['k4', 'a1'] })).toEqual({
			v: 1,
			kind: 'worker-presence',
			machine: 'mac-m2',
			at: '2026-12-25T11:20:00Z',
			freeSlots: 1,
			running: ['a1', 'k4'],
		});
	});

	it('never reports negative free slots when more requests are held than slots', () => {
		expect(WorkerDocuments.presence({ machine: 'm', at: 'x', capacity: 1, running: ['a', 'b'] }).freeSlots).toBe(0);
	});
});
