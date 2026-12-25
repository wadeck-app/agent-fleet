import { describe, expect, it } from 'vitest';

import { InMemoryRequestStore } from './InMemoryRequestStore.js';
import type { FlowRequest } from './RequestDocument.js';

const request: FlowRequest = { v: 1, kind: 'flow-request', requestId: 'r1', flow: 'f', project: 'p', params: {}, requester: 'me', createdAt: '2026-12-25T11:00:00Z' };

describe('InMemoryRequestStore', () => {
	it('stores copies, journals saves, and can fail the next write', async () => {
		const journal: string[] = [];
		const store = new InMemoryRequestStore(journal);
		const record = { state: 'received' as const, request, peer: 'mac-a' };
		await store.put(record);
		record.request.flow = 'mutated';
		expect((await store.get('r1'))?.request.flow).toBe('f');
		expect(await store.list()).toHaveLength(1);
		expect(await store.get('none')).toBeUndefined();
		expect(journal).toEqual(['save:received']);

		store.failNextPut();
		await expect(store.put({ state: 'received', request, peer: 'mac-a' })).rejects.toThrow(/simulated/);
		await store.put({ state: 'received', request, peer: 'mac-a' });
	});
});
