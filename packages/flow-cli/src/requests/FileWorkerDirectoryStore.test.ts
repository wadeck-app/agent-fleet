import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { FileWorkerDirectoryStore } from './FileWorkerDirectoryStore.js';
import type { WorkerEntry } from './WorkerDirectoryStore.js';

const entry = (machine: string, version = '1'): WorkerEntry => ({
	machine,
	registration: { v: 1, kind: 'worker-registration', machine, version, flows: [], registeredAt: '2026-12-25T11:20:00Z' },
});

describe('FileWorkerDirectoryStore', () => {
	let directory: string;
	let store: FileWorkerDirectoryStore;

	beforeEach(async () => {
		directory = await mkdtemp(join(tmpdir(), 'worker-directory-'));
		store = new FileWorkerDirectoryStore(join(directory, 'workers'));
	});

	afterEach(async () => {
		await rm(directory, { recursive: true, force: true });
	});

	it('keeps the directory under the flow config dir', () => {
		expect(FileWorkerDirectoryStore.defaultDirectory(join('x', 'flow'))).toBe(join('x', 'flow', 'worker-directory'));
	});

	it('is empty before anything is saved (the directory does not exist yet)', async () => {
		expect(await store.list()).toEqual([]);
		expect(await store.get('a')).toBeUndefined();
	});

	it('round-trips an entry and replaces it on a second put', async () => {
		await store.put(entry('mac-m2', '1'));
		await store.put(entry('mac-m2', '2'));
		expect(await store.get('mac-m2')).toEqual(entry('mac-m2', '2'));
		expect(await store.list()).toEqual([entry('mac-m2', '2')]);
	});

	it('leaves no temp file behind', async () => {
		await store.put(entry('a'));
		expect(await readdir(join(directory, 'workers'))).toEqual(['a.json']);
	});

	it('keeps machines whose names are unsafe as file names apart', async () => {
		const names = ['../evil', 'a/b', 'a:b', 'what*', 'a b'];
		for (const name of names) {
			await store.put(entry(name));
		}
		expect((await store.list()).map(item => item.machine).sort()).toEqual([...names].sort());
		expect((await readdir(join(directory, 'workers'))).every(file => /^[A-Za-z0-9._%-]+$/.test(file))).toBe(true);
		expect(await store.get('../evil')).toEqual(entry('../evil'));
	});

	it('refuses a file that is not JSON, naming the file and a fix', async () => {
		await store.put(entry('a'));
		await writeFile(join(directory, 'workers', 'a.json'), '{oops', 'utf8');
		await expect(store.get('a')).rejects.toThrow(/a\.json is not valid JSON.*Fix:/);
		await expect(store.list()).rejects.toThrow('not valid JSON');
	});

	it('refuses a file of unknown shape', async () => {
		await store.put(entry('a'));
		await writeFile(join(directory, 'workers', 'a.json'), '{"x":1}', 'utf8');
		await expect(store.list()).rejects.toThrow(/unknown shape.*Fix:/);
	});

	it('refuses an entry without a registration (an entry of a version that kept only a presence)', async () => {
		await store.put(entry('a'));
		await writeFile(join(directory, 'workers', 'a.json'), '{"machine":"a","presence":{}}', 'utf8');
		await expect(store.get('a')).rejects.toThrow(/no "registration".*Fix: delete it/);
	});

	it('remove deletes the entry, keeps a mark, and the mark is not listed as a machine', async () => {
		await store.put(entry('a'));
		await store.put(entry('b'));
		await store.remove({ machine: 'a', at: '2026-12-25T12:00:00Z', entry: 'u1' });
		expect(await store.get('a')).toBeUndefined();
		expect(await store.getRemoval('a')).toEqual({ machine: 'a', at: '2026-12-25T12:00:00Z', entry: 'u1' });
		expect((await store.list()).map(item => item.machine)).toEqual(['b']);
	});

	it('remove of a machine that was never registered still keeps the mark', async () => {
		await store.remove({ machine: 'ghost', at: '2026-12-25T12:00:00Z', entry: 'u2' });
		expect(await store.getRemoval('ghost')).toBeDefined();
		expect(await store.list()).toEqual([]);
	});

	it('has no removal mark before any unregister', async () => {
		expect(await store.getRemoval('a')).toBeUndefined();
	});

	it('keeps the entry id of the replicated entry', async () => {
		await store.put({ ...entry('a'), entry: 'p9' });
		expect((await store.get('a'))?.entry).toBe('p9');
	});

	it('keeps `by` on the entry and on the removal mark; files written without it read as unbound', async () => {
		await store.put({ ...entry('a'), by: 'uuid-a' });
		expect((await store.get('a'))?.by).toBe('uuid-a');
		await store.remove({ machine: 'a', at: '2026-12-25T12:00:00Z', entry: 'u1', by: 'uuid-a' });
		expect(await store.getRemoval('a')).toEqual({ machine: 'a', at: '2026-12-25T12:00:00Z', entry: 'u1', by: 'uuid-a' });
		await store.put(entry('b'));
		expect((await store.get('b'))?.by).toBeUndefined();
		await store.remove({ machine: 'b', at: '2026-12-25T12:00:00Z', entry: 'u2' });
		expect((await store.getRemoval('b'))?.by).toBeUndefined();
	});
});
