import { describe, expect, it } from 'vitest';

import { InMemoryWorkerDirectoryStore } from './InMemoryWorkerDirectoryStore.js';
import { FakePeerOnlineState } from './testing/FakePeerOnlineState.js';
import type { WorkerEntry } from './WorkerDirectoryStore.js';
import { WorkerMachineListing } from './WorkerMachineListing.js';

const NOW = new Date('2026-12-25T12:00:00Z');
const ago = (seconds: number): string => new Date(NOW.getTime() - seconds * 1000).toISOString();

const entry = (machine: string, registeredAgoSeconds = 36000): WorkerEntry => ({
	machine,
	registration: { v: 1, kind: 'worker-registration', machine, version: '1', flows: [], registeredAt: ago(registeredAgoSeconds) },
});

const lines = (directory: WorkerEntry[], online: string[] = []): string[] => WorkerMachineListing.lines(directory, new Set(online), NOW);

describe('WorkerMachineListing', () => {
	it('prints both states in the words of the doc, ordered by name', () => {
		expect(lines([entry('mac-m2', 720), entry('thinkcentre'), entry('pc-wfollonier')], ['thinkcentre'])).toEqual([
			'mac-m2         registered, offline (last registration 12 min ago)',
			'pc-wfollonier  registered, offline (last registration 10 h ago)',
			'thinkcentre    registered, online',
		]);
	});

	it.each([
		[30, '30 s'],
		[150, '2 min'],
		[59 * 60, '59 min'],
		[47 * 3600, '47 h'],
		[3 * 86400, '3 d'],
	])('writes an age of %i s as "%s"', (seconds, text) => {
		expect(lines([entry('a', seconds)])).toEqual([`a  registered, offline (last registration ${text} ago)`]);
	});

	it('fails with an actionable message when nothing was ever received', () => {
		expect(() => lines([])).toThrow('no worker announced itself yet; check that requests.enabled is true on the workers');
	});

	it('reads the store and the peers', async () => {
		const store = new InMemoryWorkerDirectoryStore();
		await store.put(entry('a'));
		await store.put(entry('b'));
		const peers = new FakePeerOnlineState().set(['a'], ['b']);
		expect(await WorkerMachineListing.read(store, peers, NOW)).toEqual(['a  registered, online', 'b  registered, offline (last registration 10 h ago)']);
	});

	it('does not ask the peers when the directory is empty', async () => {
		const peers = new FakePeerOnlineState();
		peers.failure = new Error('must not be called');
		await expect(WorkerMachineListing.read(new InMemoryWorkerDirectoryStore(), peers, NOW)).rejects.toThrow('no worker announced itself yet');
	});

	it('lets a failure to read the peers reach the caller', async () => {
		const store = new InMemoryWorkerDirectoryStore();
		await store.put(entry('a'));
		const peers = new FakePeerOnlineState();
		peers.failure = new Error('machine list failed');
		await expect(WorkerMachineListing.read(store, peers, NOW)).rejects.toThrow('machine list failed');
	});
});
