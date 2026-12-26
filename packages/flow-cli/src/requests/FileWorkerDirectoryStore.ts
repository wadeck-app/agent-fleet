import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { WorkerDirectoryStore, WorkerEntry, WorkerRemoval } from './WorkerDirectoryStore.js';

/**
 * One `<encoded machine>.json` per machine in `directory` (chosen by the caller), written to a temp file then renamed: a
 * crash leaves the previous entry or the new one, never a torn file. The machine name is percent-encoded so any name is a
 * safe file name; case-insensitive file systems would merge names that differ only by case.
 */
export class FileWorkerDirectoryStore implements WorkerDirectoryStore {
	constructor(private readonly directory: string) {}

	/** Where the coordinator keeps the directory: `<flow config dir>/worker-directory`. */
	static defaultDirectory(configDir: string): string {
		return join(configDir, 'worker-directory');
	}

	async get(machine: string): Promise<WorkerEntry | undefined> {
		const file = this.fileOf(machine);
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

	async put(entry: WorkerEntry): Promise<void> {
		await mkdir(this.directory, { recursive: true });
		const file = this.fileOf(entry.machine);
		const temp = `${file}.tmp`;
		await writeFile(temp, JSON.stringify(entry), 'utf8');
		await rename(temp, file);
	}

	async list(): Promise<WorkerEntry[]> {
		let names: string[];
		try {
			names = await readdir(this.directory);
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
				return [];
			}
			throw error;
		}
		const entries: WorkerEntry[] = [];
		for (const name of names.filter(candidate => candidate.endsWith('.json')).sort()) {
			const file = join(this.directory, name);
			entries.push(this.parse(file, await readFile(file, 'utf8')));
		}
		return entries;
	}

	async getRemoval(machine: string): Promise<WorkerRemoval | undefined> {
		const file = this.removalFileOf(machine);
		let text: string;
		try {
			text = await readFile(file, 'utf8');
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
			throw new Error(`Worker removal mark ${file} is not valid JSON (${String(error)}). Fix: delete it; the next unregister of that machine writes it again.`);
		}
		const removal = value as Partial<WorkerRemoval> | null;
		if (removal === null || typeof removal !== 'object' || removal.machine !== machine || typeof removal.at !== 'string' || typeof removal.entry !== 'string') {
			throw new Error(`Worker removal mark ${file} has an unknown shape. Fix: delete it, or update flow-cli if it was written by a newer version.`);
		}
		return { machine: removal.machine, at: removal.at, entry: removal.entry, ...(typeof removal.by === 'string' ? { by: removal.by } : {}) };
	}

	async remove(removal: WorkerRemoval): Promise<void> {
		await mkdir(this.directory, { recursive: true });
		const file = this.removalFileOf(removal.machine);
		const temp = `${file}.tmp`;
		await writeFile(temp, JSON.stringify(removal), 'utf8');
		await rename(temp, file);
		// The mark is written first: a crash between the two leaves the registration listed next to its mark, and the replay of the entry deletes it.
		await rm(this.fileOf(removal.machine), { force: true });
	}

	private encoded(machine: string): string {
		return encodeURIComponent(machine).replace(/[!'()*~]/g, character => `%${character.charCodeAt(0).toString(16).toUpperCase()}`);
	}

	private fileOf(machine: string): string {
		return join(this.directory, `${this.encoded(machine)}.json`);
	}

	/** Not `.json`: `list()` reads only the registrations. */
	private removalFileOf(machine: string): string {
		return join(this.directory, `${this.encoded(machine)}.removed`);
	}

	private parse(file: string, text: string): WorkerEntry {
		let value: unknown;
		try {
			value = JSON.parse(text);
		} catch (error) {
			throw new Error(`Worker directory entry ${file} is not valid JSON (${String(error)}). Fix: delete it; the worker registers again when its flows or version change, or when its daemon is reset.`);
		}
		const entry = value as Partial<WorkerEntry> | null;
		if (entry === null || typeof entry !== 'object' || typeof entry.machine !== 'string' || entry.machine === '' || typeof entry.registration !== 'object' || entry.registration === null) {
			throw new Error(`Worker directory entry ${file} has an unknown shape (no "machine" or no "registration"). Fix: delete it, or update flow-cli if it was written by a newer version.`);
		}
		return {
			machine: entry.machine,
			registration: entry.registration,
			...(typeof entry.entry === 'string' ? { entry: entry.entry } : {}),
			...(typeof entry.by === 'string' ? { by: entry.by } : {}),
		};
	}
}
