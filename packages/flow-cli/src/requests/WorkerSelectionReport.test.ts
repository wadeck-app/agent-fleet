import { describe, expect, it } from 'vitest';

import { InMemoryWorkerDirectoryStore } from './InMemoryWorkerDirectoryStore.js';
import { WorkerSelectionReport } from './WorkerSelectionReport.js';

const NOW = new Date('2026-12-25T12:00:00Z');

async function storeWith(machines: { machine: string; presenceAt?: string; freeSlots?: number }[]): Promise<InMemoryWorkerDirectoryStore> {
	const store = new InMemoryWorkerDirectoryStore();
	for (const { machine, presenceAt, freeSlots } of machines) {
		await store.put({
			machine,
			registration: {
				v: 1,
				kind: 'worker-registration',
				machine,
				version: '1',
				capacity: 1,
				flows: [{ flow: 'sandbox-probe', project: 'flow-probe' }],
				registeredAt: '2026-12-25T11:00:00Z',
			},
			...(presenceAt === undefined ? {} : { presence: { v: 1, kind: 'worker-presence', machine, at: presenceAt, freeSlots: freeSlots ?? 1, running: [] } }),
		});
	}
	return store;
}

const read = (store: InMemoryWorkerDirectoryStore, excluded: string[] = [], flow = 'sandbox-probe') =>
	WorkerSelectionReport.read({ store, flow, project: 'flow-probe', now: NOW, presenceFreshnessSeconds: 120, excluded: new Set(excluded) });

describe('WorkerSelectionReport', () => {
	it('selects an awake free worker', async () => {
		const selection = await read(await storeWith([{ machine: 'mac-m2', presenceAt: '2026-12-25T11:59:30Z' }]));
		expect(WorkerSelectionReport.json(selection)).toBe('{"worker":"mac-m2","asleep":false}');
		expect(WorkerSelectionReport.text(selection)).toBe('worker: mac-m2 (awake, free)');
	});

	it('selects a sleeping worker and says so', async () => {
		const selection = await read(await storeWith([{ machine: 'mac-m2' }]));
		expect(WorkerSelectionReport.json(selection)).toBe('{"worker":"mac-m2","asleep":true}');
		expect(WorkerSelectionReport.text(selection)).toContain('asleep: ask machine to wake it');
	});

	it('skips an excluded worker', async () => {
		const store = await storeWith([{ machine: 'a' }, { machine: 'b' }]);
		expect(WorkerSelectionReport.json(await read(store, ['a']))).toBe('{"worker":"b","asleep":true}');
	});

	it('reports a pending request with its reason', async () => {
		const store = await storeWith([{ machine: 'mac-m2', presenceAt: '2026-12-25T11:59:30Z', freeSlots: 0 }]);
		const selection = await read(store);
		expect(JSON.parse(WorkerSelectionReport.json(selection))).toEqual({ pending: true, reason: 'every registered worker for sandbox-probe is busy' });
		expect(WorkerSelectionReport.text(selection)).toBe('pending: every registered worker for sandbox-probe is busy');
	});

	it('reports a pending request when no worker lists the flow', async () => {
		const selection = await read(await storeWith([{ machine: 'mac-m2' }]), [], 'other-flow');
		expect(selection).toEqual({ kind: 'pending', reason: 'no registered worker can run other-flow in flow-probe' });
	});

	it('fails with a fix when the directory is empty', async () => {
		await expect(read(new InMemoryWorkerDirectoryStore())).rejects.toThrow(/no worker announced itself yet.*requests\.collectWorkers/);
	});
});
