import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import type { AnnouncementState, AnnouncementStateStore } from './AnnouncementStateStore.js';

/**
 * One JSON file, written to a temp file then renamed: a crash leaves the previous state or the new one. The extension is
 * not `.json` on purpose: the request store reads every `.json` of its directory as a request record.
 */
export class FileAnnouncementStateStore implements AnnouncementStateStore {
	constructor(private readonly file: string) {}

	/** Where the worker keeps it: next to the request records. */
	static defaultFile(requestsDirectory: string): string {
		return join(requestsDirectory, 'worker-announcement.state');
	}

	async load(): Promise<AnnouncementState | undefined> {
		let text: string;
		try {
			text = await readFile(this.file, 'utf8');
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
				return undefined;
			}
			throw error;
		}
		let value: unknown;
		try {
			value = JSON.parse(text);
		} catch (error) {
			throw new Error(`Announcement state ${this.file} is not valid JSON (${String(error)}). Fix: delete it; the registration is sent again to every peer.`);
		}
		const state = value as Partial<AnnouncementState> | null;
		if (
			state === null ||
			typeof state !== 'object' ||
			typeof state.contentHash !== 'string' ||
			typeof state.registeredAt !== 'string' ||
			!Array.isArray(state.announcedTo) ||
			state.announcedTo.some(name => typeof name !== 'string')
		) {
			throw new Error(`Announcement state ${this.file} has an unknown shape. Fix: delete it (the registration is sent again to every peer), or update flow-cli if a newer version wrote it.`);
		}
		return state as AnnouncementState;
	}

	async save(state: AnnouncementState): Promise<void> {
		await mkdir(dirname(this.file), { recursive: true });
		const temp = `${this.file}.tmp`;
		await writeFile(temp, JSON.stringify(state), 'utf8');
		await rename(temp, this.file);
	}
}
