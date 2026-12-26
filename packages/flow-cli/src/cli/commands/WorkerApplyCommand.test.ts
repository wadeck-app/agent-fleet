import { Command } from 'commander';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FileWorkerDirectoryStore } from '../../requests/FileWorkerDirectoryStore';
import { registerWorkerApplyCommand } from './WorkerApplyCommand';

describe('flow worker apply command', () => {
	let configDir: string;
	let logSpy: ReturnType<typeof vi.spyOn>;
	let errorSpy: ReturnType<typeof vi.spyOn>;
	let exitSpy: ReturnType<typeof vi.spyOn>;
	let stdin: () => string;

	beforeEach(() => {
		configDir = fs.mkdtempSync(path.join(os.tmpdir(), 'apply-cmd-'));
		stdin = () => '{"version":"1","flows":[{"flow":"build","project":"app"}]}';
		logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
		errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
		exitSpy = vi.spyOn(process, 'exit').mockImplementation(code => {
			throw new Error(`exit ${String(code)}`);
		});
	});

	afterEach(() => {
		vi.restoreAllMocks();
		fs.rmSync(configDir, { recursive: true, force: true });
	});

	const store = (): FileWorkerDirectoryStore => new FileWorkerDirectoryStore(FileWorkerDirectoryStore.defaultDirectory(configDir));
	const run = (...args: string[]): Promise<Command> => {
		const worker = new Command('worker');
		worker.exitOverride();
		registerWorkerApplyCommand(worker, () => configDir, () => stdin());
		return worker.parseAsync(['node', 'test', 'apply', ...args]);
	};
	const flags = ['--machine', 'mac', '--at', '2026-12-25T10:00:00Z', '--schema', '1', '--entry', 'p1', '--by', 'uuid-a'];

	it('registers from stdin and prints [ok]', async () => {
		await run('register', ...flags, '--stdin');
		expect((await store().get('mac'))?.registration.flows).toEqual([{ flow: 'build', project: 'app' }]);
		expect((await store().get('mac'))?.by).toBe('uuid-a');
		expect(String(logSpy.mock.calls[0]?.[0])).toMatch(/^\[ok\] registered mac/);
	});

	it('unregisters', async () => {
		await run('register', ...flags, '--stdin');
		await run('unregister', '--machine', 'mac', '--at', '2026-12-25T11:00:00Z', '--schema', '1', '--entry', 'u1', '--by', 'uuid-a');
		expect(await store().get('mac')).toBeUndefined();
	});

	it('exits 3 when another --by changes a name', async () => {
		await run('register', ...flags, '--stdin');
		await expect(run('unregister', '--machine', 'mac', '--at', '2026-12-25T11:00:00Z', '--schema', '1', '--entry', 'u1', '--by', 'uuid-b')).rejects.toThrow('exit 3');
		expect(errorSpy.mock.calls.join('\n')).toMatch(/registered by uuid-a/);
		expect(await store().get('mac')).toBeDefined();
	});

	it('exits 4 on an unsupported schema', async () => {
		await expect(run('register', '--machine', 'mac', '--at', '2026-12-25T10:00:00Z', '--schema', '9', '--entry', 'p1', '--by', 'uuid-a', '--stdin')).rejects.toThrow('exit 4');
		expect(errorSpy.mock.calls.join('\n')).toMatch(/update flow/);
	});

	it('exits 3 on a refusal and writes nothing', async () => {
		await expect(run('register', ...flags)).rejects.toThrow('exit 3');
		expect(await store().list()).toEqual([]);
	});

	it('exits 1 when stdin cannot be read', async () => {
		stdin = () => {
			throw new Error('stdin closed');
		};
		await expect(run('register', ...flags, '--stdin')).rejects.toThrow('exit 1');
		expect(exitSpy).toHaveBeenCalledWith(1);
	});
});
