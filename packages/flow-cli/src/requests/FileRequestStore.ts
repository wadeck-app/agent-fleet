import { mkdir, readdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { RequestRecord, RequestStore } from './RequestStore.js';

const STATES = ['received', 'running', 'finished', 'delivered'];

/**
 * One `<requestId>.json` per request in `directory` (chosen by the caller), written to a temp file then renamed: a crash
 * leaves the previous record or the new one, never a torn file.
 * Case-insensitive file systems would merge ids that differ only by case.
 */
export class FileRequestStore implements RequestStore {
	constructor(private readonly directory: string) {}

	async get(requestId: string): Promise<RequestRecord | undefined> {
		const file = this.fileOf(requestId);
		let text: string;
		try {
			text = await readFile(file, 'utf8');
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
				return undefined;
			}
			throw error;
		}
		return this.parse(file, text);
	}

	async put(record: RequestRecord): Promise<void> {
		await mkdir(this.directory, { recursive: true });
		const file = this.fileOf(record.request.requestId);
		const temp = `${file}.tmp`;
		await writeFile(temp, JSON.stringify(record), 'utf8');
		await rename(temp, file);
	}

	async list(): Promise<RequestRecord[]> {
		let names: string[];
		try {
			names = await readdir(this.directory);
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
				return [];
			}
			throw error;
		}
		const records: RequestRecord[] = [];
		for (const name of names.filter(entry => entry.endsWith('.json')).sort()) {
			const file = join(this.directory, name);
			records.push(this.parse(file, await readFile(file, 'utf8')));
		}
		return records;
	}

	private fileOf(requestId: string): string {
		return join(this.directory, `${requestId}.json`);
	}

	private parse(file: string, text: string): RequestRecord {
		let value: unknown;
		try {
			value = JSON.parse(text);
		} catch (error) {
			throw new Error(`Request record ${file} is not valid JSON (${String(error)}). Fix: restore it from a backup or delete it (the requester will resend and the run, if any, must be checked in flow history).`);
		}
		const record = value as Partial<RequestRecord> | null;
		if (record === null || typeof record !== 'object' || !STATES.includes(String(record.state)) || typeof record.request?.requestId !== 'string') {
			throw new Error(`Request record ${file} has an unknown shape. Fix: delete it, or update flow-cli if it was written by a newer version.`);
		}
		if (typeof record.peer !== 'string' || record.peer === '') {
			throw new Error(`Request record ${file} has no peer (the machine the result goes back to). Fix: delete it (the requester will resend; check flow history for a run already started), or set "peer" to the requester machine name.`);
		}
		return record as RequestRecord;
	}
}
