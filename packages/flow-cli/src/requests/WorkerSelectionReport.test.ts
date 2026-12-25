import { describe, expect, it } from 'vitest';

import { InMemoryWorkerDirectoryStore } from './InMemoryWorkerDirectoryStore.js';
import { FakePeerOnlineState } from './testing/FakePeerOnlineState.js';
import { WorkerSelectionReport } from './WorkerSelectionReport.js';

async function storeWith(machines: string[]): Promise<InMemoryWorkerDirectoryStore> {
	const store = new InMemoryWorkerDirectoryStore();
	for (const machine of machines) {
		await store.put({
			machine,
			registration: {
				v: 1,
				kind: 'worker-registration',
				machine,
				version: '1',
				flows: [{ flow: 'sandbox-probe', project: 'flow-probe' }],
				registeredAt: '2026-12-25T11:00:00Z',
			},
		});
	}
	return store;
}

const read = (store: InMemoryWorkerDirectoryStore, peers: FakePeerOnlineState, excluded: string[] = [], flow = 'sandbox-probe') =>
	WorkerSelectionReport.read({ store, peers, flow, project: 'flow-probe', excluded: new Set(excluded) });

describe('WorkerSelectionReport', () => {
	it('selects an online worker', async () => {
		const selection = await read(await storeWith(['mac-m2']), new FakePeerOnlineState().set(['mac-m2']));
		expect(WorkerSelectionReport.json(selection)).toBe('{"worker":"mac-m2","asleep":false}');
		expect(WorkerSelectionReport.text(selection)).toBe('worker: mac-m2 (online)');
	});

	it('selects an offline registered worker and says so', async () => {
		const selection = await read(await storeWith(['mac-m2']), new FakePeerOnlineState().set([], ['mac-m2']));
		expect(WorkerSelectionReport.json(selection)).toBe('{"worker":"mac-m2","asleep":true}');
		expect(WorkerSelectionReport.text(selection)).toContain('asleep: ask machine to wake it');
	});

	it('skips an excluded worker', async () => {
		const store = await storeWith(['a', 'b']);
		expect(WorkerSelectionReport.json(await read(store, new FakePeerOnlineState().set([]), ['a']))).toBe('{"worker":"b","asleep":true}');
	});

	it('reports a pending request when no worker lists the flow', async () => {
		const selection = await read(await storeWith(['mac-m2']), new FakePeerOnlineState().set(['mac-m2']), [], 'other-flow');
		expect(selection).toEqual({ kind: 'pending', reason: 'no registered worker can run other-flow in flow-probe' });
		expect(WorkerSelectionReport.json(selection)).toBe('{"pending":true,"reason":"no registered worker can run other-flow in flow-probe"}');
		expect(WorkerSelectionReport.text(selection)).toBe('pending: no registered worker can run other-flow in flow-probe');
	});

	it('fails with a fix when the directory is empty, without asking the peers', async () => {
		const peers = new FakePeerOnlineState();
		peers.failure = new Error('must not be called');
		await expect(read(new InMemoryWorkerDirectoryStore(), peers)).rejects.toThrow(/no worker announced itself yet.*requests\.collectWorkers/);
	});

	it('lets a failure to read the peers reach the caller', async () => {
		const peers = new FakePeerOnlineState();
		peers.failure = new Error('machine list failed');
		await expect(read(await storeWith(['a']), peers)).rejects.toThrow('machine list failed');
	});
});
