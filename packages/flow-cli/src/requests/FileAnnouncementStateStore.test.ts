import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { FileAnnouncementStateStore } from './FileAnnouncementStateStore.js';

describe('FileAnnouncementStateStore', () => {
	let directory: string;
	let file: string;

	beforeEach(() => {
		directory = fs.mkdtempSync(path.join(os.tmpdir(), 'announce-'));
		file = FileAnnouncementStateStore.defaultFile(path.join(directory, 'requests'));
	});

	afterEach(() => {
		fs.rmSync(directory, { recursive: true, force: true });
	});

	it('is not a .json file, so the request store never reads it', () => {
		expect(path.extname(file)).not.toBe('.json');
	});

	it('loads nothing when the file does not exist', async () => {
		expect(await new FileAnnouncementStateStore(file).load()).toBeUndefined();
	});

	it('saves (creating the directory) then loads the same state', async () => {
		const store = new FileAnnouncementStateStore(file);
		const state = { contentHash: 'abc', proposedAt: '2026-12-25T11:00:00Z' };
		await store.save(state);
		expect(await store.load()).toEqual(state);
	});

	it('clear forgets the state, and is fine when there is none', async () => {
		const store = new FileAnnouncementStateStore(file);
		await store.clear();
		await store.save({ contentHash: 'abc', proposedAt: '2026-12-25T11:00:00Z' });
		await store.clear();
		expect(await store.load()).toBeUndefined();
	});

	it.each([
		['text that is not JSON', 'nope', 'not valid JSON'],
		['a JSON without the fields', '{"contentHash":"x"}', 'unknown shape'],
	])('refuses %s with a fix', async (_name, text, reason) => {
		fs.mkdirSync(path.dirname(file), { recursive: true });
		fs.writeFileSync(file, text);
		await expect(new FileAnnouncementStateStore(file).load()).rejects.toThrow(new RegExp(`${reason}.*Fix: delete it`, 's'));
	});
});
