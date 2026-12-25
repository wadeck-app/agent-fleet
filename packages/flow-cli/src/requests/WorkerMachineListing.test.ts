import { describe, expect, it } from 'vitest';

import { InMemoryWorkerDirectoryStore } from './InMemoryWorkerDirectoryStore.js';
import type { WorkerEntry } from './WorkerDirectoryStore.js';
import { WorkerMachineListing } from './WorkerMachineListing.js';

const NOW = new Date('2026-12-25T12:00:00Z');
const ago = (seconds: number): string => new Date(NOW.getTime() - seconds * 1000).toISOString();

function entry(machine: string, capacity: number, presence?: { agoSeconds: number; freeSlots: number; running?: string[] }, registeredAgoSeconds = 36000): WorkerEntry {
	return {
		machine,
		registration: { v: 1, kind: 'worker-registration', machine, version: '1', capacity, flows: [], registeredAt: ago(registeredAgoSeconds) },
		...(presence === undefined
			? {}
			: { presence: { v: 1 as const, kind: 'worker-presence' as const, machine, at: ago(presence.agoSeconds), freeSlots: presence.freeSlots, running: presence.running ?? [] } }),
	};
}

const lines = (directory: WorkerEntry[]): string[] => WorkerMachineListing.lines(directory, NOW, 120);

describe('WorkerMachineListing', () => {
	it('prints the three states in the words of the doc', () => {
		expect(
			lines([
				entry('mac-m2', 1, { agoSeconds: 720, freeSlots: 1 }),
				entry('thinkcentre', 2, { agoSeconds: 10, freeSlots: 1 }),
				entry('pc-wfollonier', 1, { agoSeconds: 10, freeSlots: 0, running: ['k4b48rqg'] }),
			]),
		).toEqual([
			'mac-m2         registered, asleep (last seen 12 min ago)',
			'pc-wfollonier  awake, busy (0 of 1 slots, running k4b48rqg)',
			'thinkcentre    awake, free (1 of 2 slots)',
		]);
	});

	it('lists several running ids, and omits "running" when none is known', () => {
		expect(lines([entry('a', 2, { agoSeconds: 1, freeSlots: 0, running: ['k1', 'k2'] })])).toEqual(['a  awake, busy (0 of 2 slots, running k1, k2)']);
		expect(lines([entry('a', 2, { agoSeconds: 1, freeSlots: 0 })])).toEqual(['a  awake, busy (0 of 2 slots)']);
	});

	it('uses the registration date as last seen for a machine that never sent a presence', () => {
		expect(lines([entry('a', 1, undefined, 7200)])).toEqual(['a  registered, asleep (last seen 2 h ago)']);
	});

	it.each([
		[150, '2 min'],
		[59 * 60, '59 min'],
		[47 * 3600, '47 h'],
		[3 * 86400, '3 d'],
	])('writes an age of %i s as "%s"', (seconds, text) => {
		expect(lines([entry('a', 1, { agoSeconds: seconds, freeSlots: 1 }, 10 * 86400)])).toEqual([`a  registered, asleep (last seen ${text} ago)`]);
	});

	it('writes an age under a minute in seconds', () => {
		expect(WorkerMachineListing.lines([entry('a', 1, { agoSeconds: 30, freeSlots: 1 })], NOW, 5)).toEqual(['a  registered, asleep (last seen 30 s ago)']);
	});

	it('does not list a machine known only by a presence', () => {
		const onlyPresence: WorkerEntry = { machine: 'ghost', presence: { v: 1, kind: 'worker-presence', machine: 'ghost', at: ago(1), freeSlots: 1, running: [] } };
		expect(lines([entry('a', 1, { agoSeconds: 1, freeSlots: 1 }), onlyPresence])).toEqual(['a  awake, free (1 of 1 slots)']);
	});

	it('fails with an actionable message when nothing was ever received', () => {
		expect(() => lines([])).toThrow('no worker announced itself yet; check requests.coordinator on the workers');
	});

	it('fails the same way when only presences were received', () => {
		const onlyPresence: WorkerEntry = { machine: 'ghost', presence: { v: 1, kind: 'worker-presence', machine: 'ghost', at: ago(1), freeSlots: 1, running: [] } };
		expect(() => lines([onlyPresence])).toThrow('no worker announced itself yet');
	});

	it('reads the store', async () => {
		const store = new InMemoryWorkerDirectoryStore();
		await store.put(entry('a', 1, { agoSeconds: 1, freeSlots: 1 }));
		expect(await WorkerMachineListing.read(store, NOW, 120)).toEqual(['a  awake, free (1 of 1 slots)']);
	});
});
