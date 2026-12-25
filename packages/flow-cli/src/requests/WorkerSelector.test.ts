import { describe, expect, it } from 'vitest';

import type { WorkerEntry } from './WorkerDirectoryStore.js';
import { WorkerSelector } from './WorkerSelector.js';

const NOW = new Date('2026-12-25T12:00:00Z');
const FRESHNESS = 120;

interface Spec {
	flows?: { flow: string; project: string }[];
	capacity?: number;
	registeredAt?: string;
	/** Seconds before NOW; undefined = never sent a presence. */
	presenceAgeSeconds?: number;
	freeSlots?: number;
}

function worker(machine: string, spec: Spec = {}): WorkerEntry {
	return {
		machine,
		registration: {
			v: 1,
			kind: 'worker-registration',
			machine,
			version: '1',
			capacity: spec.capacity ?? 2,
			flows: spec.flows ?? [{ flow: 'probe', project: 'p' }],
			registeredAt: spec.registeredAt ?? '2026-12-25T08:00:00Z',
		},
		...(spec.presenceAgeSeconds === undefined
			? {}
			: {
					presence: {
						v: 1 as const,
						kind: 'worker-presence' as const,
						machine,
						at: new Date(NOW.getTime() - spec.presenceAgeSeconds * 1000).toISOString(),
						freeSlots: spec.freeSlots ?? 1,
						running: [],
					},
				}),
	};
}

const select = (directory: WorkerEntry[], excluded: string[] = [], flow = 'probe', project = 'p') =>
	WorkerSelector.select({ directory, flow, project, now: NOW, presenceFreshnessSeconds: FRESHNESS, excluded: new Set(excluded) });

describe('WorkerSelector', () => {
	it('is pending with the doc reason when nobody is registered for the flow in the project', () => {
		expect(select([])).toEqual({ kind: 'pending', reason: 'no registered worker can run probe in p' });
		expect(select([worker('a', { flows: [{ flow: 'probe', project: 'other' }] })])).toEqual({
			kind: 'pending',
			reason: 'no registered worker can run probe in p',
		});
	});

	it('ignores a machine known only by a presence', () => {
		const entry = worker('a', { presenceAgeSeconds: 1 });
		delete entry.registration;
		expect(select([entry]).kind).toBe('pending');
	});

	it('picks the awake worker with the most free slots', () => {
		const result = select([worker('a', { presenceAgeSeconds: 10, freeSlots: 1 }), worker('b', { presenceAgeSeconds: 10, freeSlots: 2 })]);
		expect(result).toEqual({ kind: 'worker', worker: 'b', asleep: false });
	});

	it('breaks a tie of free slots by machine name', () => {
		const result = select([worker('b', { presenceAgeSeconds: 10 }), worker('a', { presenceAgeSeconds: 10 })]);
		expect(result).toEqual({ kind: 'worker', worker: 'a', asleep: false });
	});

	it('prefers an awake free worker over a more recently seen asleep one', () => {
		const result = select([worker('asleep', { presenceAgeSeconds: 200 }), worker('awake', { presenceAgeSeconds: 120 })]);
		expect(result).toEqual({ kind: 'worker', worker: 'awake', asleep: false });
	});

	it('treats a presence exactly at the freshness limit as awake and one second older as asleep', () => {
		expect(select([worker('a', { presenceAgeSeconds: 120 })])).toMatchObject({ asleep: false });
		expect(select([worker('a', { presenceAgeSeconds: 121 })])).toMatchObject({ asleep: true });
	});

	it('picks the asleep worker seen most recently, and says it is asleep', () => {
		const result = select([worker('a', { presenceAgeSeconds: 3600 }), worker('b', { presenceAgeSeconds: 600 })]);
		expect(result).toEqual({ kind: 'worker', worker: 'b', asleep: true });
	});

	it('uses the registration date as last seen when there never was a presence', () => {
		const result = select([worker('a', { registeredAt: '2026-12-25T07:00:00Z' }), worker('b', { registeredAt: '2026-12-25T09:00:00Z' })]);
		expect(result).toEqual({ kind: 'worker', worker: 'b', asleep: true });
	});

	it('breaks a tie of last seen by machine name', () => {
		const result = select([worker('b', { presenceAgeSeconds: 600 }), worker('a', { presenceAgeSeconds: 600 })]);
		expect(result).toMatchObject({ worker: 'a' });
	});

	it('wakes an asleep worker rather than waiting for a busy awake one', () => {
		const result = select([worker('busy', { presenceAgeSeconds: 5, freeSlots: 0 }), worker('asleep', { presenceAgeSeconds: 900 })]);
		expect(result).toEqual({ kind: 'worker', worker: 'asleep', asleep: true });
	});

	it('is pending with the doc reason when every candidate is awake and busy', () => {
		expect(select([worker('a', { presenceAgeSeconds: 5, freeSlots: 0 }), worker('b', { presenceAgeSeconds: 5, freeSlots: 0 })])).toEqual({
			kind: 'pending',
			reason: 'every registered worker for probe is busy',
		});
	});

	it('skips excluded workers', () => {
		const directory = [worker('a', { presenceAgeSeconds: 5, freeSlots: 2 }), worker('b', { presenceAgeSeconds: 5, freeSlots: 1 })];
		expect(select(directory, ['a'])).toMatchObject({ worker: 'b' });
	});

	it('is pending with its own reason when every candidate was excluded', () => {
		expect(select([worker('a', { presenceAgeSeconds: 5 })], ['a'])).toEqual({
			kind: 'pending',
			reason: 'every registered worker for probe was asked and did not answer',
		});
	});

	it('does not count an excluded machine that cannot run the flow as a candidate', () => {
		expect(select([worker('a', { flows: [{ flow: 'x', project: 'p' }] })], ['a']).kind).toBe('pending');
		expect(select([worker('a', { flows: [{ flow: 'x', project: 'p' }] })], ['a'])).toMatchObject({ reason: expect.stringContaining('no registered worker') });
	});

	it('does not change its inputs', () => {
		const directory = [worker('b', { presenceAgeSeconds: 5 }), worker('a', { presenceAgeSeconds: 5 })];
		const copy = structuredClone(directory);
		select(directory);
		expect(directory).toEqual(copy);
	});
});
