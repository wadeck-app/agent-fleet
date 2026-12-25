import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { FileRequestStore } from './FileRequestStore.js';
import type { FlowRequest } from './RequestDocument.js';
import type { RequestRecord } from './RequestStore.js';

function request(requestId: string): FlowRequest {
	return { v: 1, kind: 'flow-request', requestId, flow: 'f', project: 'p', params: {}, requester: 'me', createdAt: '2026-12-25T11:00:00Z' };
}

describe('FileRequestStore', () => {
	let root: string;
	let directory: string;

	beforeEach(async () => {
		root = await mkdtemp(join(tmpdir(), 'request-store-'));
		directory = join(root, 'requests');
	});

	afterEach(async () => {
		await rm(root, { recursive: true, force: true });
	});

	it('returns undefined and an empty list before anything is written (directory not created yet)', async () => {
		const store = new FileRequestStore(directory);
		expect(await store.get('r1')).toBeUndefined();
		expect(await store.list()).toEqual([]);
	});

	it('writes one file per requestId, replaces it per state, and leaves no temp file', async () => {
		const store = new FileRequestStore(directory);
		await store.put({ state: 'received', request: request('r1'), peer: 'mac-a' });
		await store.put({ state: 'running', request: request('r1'), peer: 'mac-a', executionId: 'e1' });
		await store.put({ state: 'received', request: request('r2'), peer: 'mac-a' });
		expect(await readdir(directory)).toEqual(['r1.json', 'r2.json']);
		expect(await store.get('r1')).toEqual({ state: 'running', request: request('r1'), peer: 'mac-a', executionId: 'e1' });
		expect((await store.list()).map(record => record.request.requestId)).toEqual(['r1', 'r2']);
	});

	it('survives a new instance on the same directory', async () => {
		const record: RequestRecord = { state: 'received', request: request('r1'), peer: 'mac-a' };
		await new FileRequestStore(directory).put(record);
		expect(await new FileRequestStore(directory).get('r1')).toEqual(record);
	});

	it('ignores leftover temp files from a crash', async () => {
		const store = new FileRequestStore(directory);
		await store.put({ state: 'received', request: request('r1'), peer: 'mac-a' });
		await writeFile(join(directory, 'r2.json.tmp'), '{torn', 'utf8');
		expect(await store.list()).toHaveLength(1);
	});

	it('fails loudly on a corrupt record, naming the file and the fix', async () => {
		const store = new FileRequestStore(directory);
		await store.put({ state: 'received', request: request('r1'), peer: 'mac-a' });
		await writeFile(join(directory, 'r1.json'), '{torn', 'utf8');
		await expect(store.get('r1')).rejects.toThrow(/r1\.json.*not valid JSON.*Fix:/);
	});

	it('fails loudly on a record of unknown shape', async () => {
		const store = new FileRequestStore(directory);
		await store.put({ state: 'received', request: request('r1'), peer: 'mac-a' });
		await writeFile(join(directory, 'r1.json'), JSON.stringify({ state: 'future', request: request('r1'), peer: 'mac-a' }), 'utf8');
		await expect(store.list()).rejects.toThrow(/unknown shape.*Fix:/);
	});

	it('fails loudly on a record without peer (written before the peer was stored), naming the fix', async () => {
		const store = new FileRequestStore(directory);
		await store.put({ state: 'received', request: request('r1'), peer: 'mac-a' });
		await writeFile(join(directory, 'r1.json'), JSON.stringify({ state: 'received', request: request('r1') }), 'utf8');
		await expect(store.get('r1')).rejects.toThrow(/r1\.json.*no peer.*Fix:/);
	});
});
