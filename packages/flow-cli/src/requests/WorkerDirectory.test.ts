import { describe, expect, it, vi } from 'vitest';

import { InMemoryWorkerDirectoryStore } from './InMemoryWorkerDirectoryStore.js';
import type { RequestLog } from './RequestWorkerLoop.js';
import { FakeRequestInbox } from './testing/FakeRequestInbox.js';
import { WorkerDirectory } from './WorkerDirectory.js';

const registration = (overrides: Record<string, unknown> = {}): string =>
	JSON.stringify({
		v: 1,
		kind: 'worker-registration',
		machine: 'mac-m2',
		version: '2026.12.25-1275-729aef3a',
		capacity: 1,
		flows: [{ flow: 'sandbox-probe', project: 'flow-probe' }],
		registeredAt: '2026-12-25T11:00:00Z',
		...overrides,
	});

const presence = (overrides: Record<string, unknown> = {}): string =>
	JSON.stringify({ v: 1, kind: 'worker-presence', machine: 'mac-m2', at: '2026-12-25T11:20:00Z', freeSlots: 1, running: [], ...overrides });

function build() {
	const journal: string[] = [];
	const registrations = new FakeRequestInbox(journal);
	const presences = new FakeRequestInbox(journal);
	const store = new InMemoryWorkerDirectoryStore();
	const log = vi.fn<RequestLog>();
	const directory = new WorkerDirectory({ registrations, presences, store, log });
	return { journal, registrations, presences, store, log, directory };
}

describe('WorkerDirectory', () => {
	it('keeps the registration and the presence of a machine together, then acks both', async () => {
		const { registrations, presences, directory } = build();
		registrations.push('r1', registration());
		presences.push('p1', presence({ running: ['k1'], freeSlots: 0 }));

		expect(await directory.ingest()).toBe(2);

		const [entry] = await directory.snapshot();
		expect(entry.machine).toBe('mac-m2');
		expect(entry.registration?.capacity).toBe(1);
		expect(entry.presence).toMatchObject({ freeSlots: 0, running: ['k1'] });
		expect(registrations.acked).toEqual(['r1']);
		expect(presences.acked).toEqual(['p1']);
	});

	it('keeps a presence that arrives before the registration', async () => {
		const { presences, directory } = build();
		presences.push('p1', presence());
		await directory.ingest();
		const [entry] = await directory.snapshot();
		expect(entry.registration).toBeUndefined();
		expect(entry.presence?.freeSlots).toBe(1);
	});

	it('saves before acking', async () => {
		const { journal, registrations, store, directory } = build();
		const put = store.put.bind(store);
		store.put = async entry => {
			journal.push('save');
			await put(entry);
		};
		registrations.push('r1', registration());
		await directory.ingest();
		expect(journal).toEqual(['save', 'ack:r1']);
	});

	it('does not ack when the save fails, and reads the document again next time', async () => {
		const { registrations, store, directory } = build();
		registrations.push('r1', registration());
		store.failNextPut();
		await expect(directory.ingest()).rejects.toThrow('directory store write failed');
		expect(registrations.acked).toEqual([]);

		expect(await directory.ingest()).toBe(1);
		expect(registrations.acked).toEqual(['r1']);
	});

	it('the latest document wins, in either arrival order', async () => {
		const { presences, directory } = build();
		presences.push('p1', presence({ at: '2026-12-25T11:30:00Z', freeSlots: 0 }));
		presences.push('p2', presence({ at: '2026-12-25T11:10:00Z', freeSlots: 1 }));
		expect(await directory.ingest()).toBe(1);
		expect((await directory.snapshot())[0].presence).toMatchObject({ at: '2026-12-25T11:30:00Z', freeSlots: 0 });
		expect(presences.acked).toEqual(['p1', 'p2']);
	});

	it('ignores (logged) a document with the same date as the one kept', async () => {
		const { registrations, log, directory } = build();
		registrations.push('r1', registration());
		registrations.push('r2', registration({ capacity: 4 }));
		expect(await directory.ingest()).toBe(1);
		expect((await directory.snapshot())[0].registration?.capacity).toBe(1);
		expect(log).toHaveBeenCalledWith('info', expect.stringContaining('Ignored a worker-registration of mac-m2'));
	});

	it.each([
		['text that is not JSON', 'nope', 'not valid JSON'],
		['a JSON array', '[]', 'not a JSON object'],
		['a wrong version', registration({ v: 2 }), '"v" must be 1'],
		['a wrong kind', presence(), '"kind" must be "worker-registration"'],
		['no machine', registration({ machine: ' ' }), '"machine"'],
		['a zero capacity', registration({ capacity: 0 }), '"capacity"'],
		['flows that are not an array', registration({ flows: 'x' }), '"flows" must be an array'],
		['a flow without project', registration({ flows: [{ flow: 'a' }] }), '"flows[0]"'],
		['a bad date', registration({ registeredAt: 'yesterday' }), '"registeredAt"'],
		['no version', registration({ version: undefined }), '"version"'],
	])('rejects a registration with %s: logs the reason, acks it, stores nothing', async (_name, raw, reason) => {
		const { registrations, log, directory } = build();
		registrations.push('r1', raw, 'mac-m2');
		expect(await directory.ingest()).toBe(0);
		expect(await directory.snapshot()).toEqual([]);
		expect(registrations.acked).toEqual(['r1']);
		expect(log).toHaveBeenCalledWith('error', expect.stringContaining(reason));
		expect(log).toHaveBeenCalledWith('error', expect.stringContaining('r1 from mac-m2'));
	});

	it.each([
		['negative free slots', presence({ freeSlots: -1 }), '"freeSlots"'],
		['fractional free slots', presence({ freeSlots: 0.5 }), '"freeSlots"'],
		['running that is not an array', presence({ running: 'k1' }), '"running"'],
		['an empty running id', presence({ running: [''] }), '"running"'],
		['a bad date', presence({ at: 'soon' }), '"at"'],
	])('rejects a presence with %s: logs the reason, acks it, stores nothing', async (_name, raw, reason) => {
		const { presences, log, directory } = build();
		presences.push('p1', raw);
		expect(await directory.ingest()).toBe(0);
		expect(await directory.snapshot()).toEqual([]);
		expect(presences.acked).toEqual(['p1']);
		expect(log).toHaveBeenCalledWith('error', expect.stringContaining(reason));
	});

	it('keeps going after a rejected document', async () => {
		const { registrations, directory } = build();
		registrations.push('r1', 'nope');
		registrations.push('r2', registration());
		expect(await directory.ingest()).toBe(1);
		expect(registrations.acked).toEqual(['r1', 'r2']);
	});

	it('lists the machines by name', async () => {
		const { registrations, directory } = build();
		registrations.push('r1', registration({ machine: 'zeta' }));
		registrations.push('r2', registration({ machine: 'alpha' }));
		await directory.ingest();
		expect((await directory.snapshot()).map(entry => entry.machine)).toEqual(['alpha', 'zeta']);
	});
});
