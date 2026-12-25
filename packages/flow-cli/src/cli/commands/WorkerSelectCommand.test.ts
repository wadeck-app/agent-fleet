import { Command } from 'commander';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FileWorkerDirectoryStore } from '../../requests/FileWorkerDirectoryStore';
import { FakePeerOnlineState } from '../../requests/testing/FakePeerOnlineState';
import { registerWorkerSelectCommand } from './WorkerSelectCommand';

describe('flow worker select command', () => {
	let configDir: string;
	let peers: FakePeerOnlineState;
	let logSpy: ReturnType<typeof vi.spyOn>;
	let errorSpy: ReturnType<typeof vi.spyOn>;

	beforeEach(() => {
		configDir = fs.mkdtempSync(path.join(os.tmpdir(), 'select-cmd-'));
		peers = new FakePeerOnlineState();
		logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
		errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
		vi.spyOn(process, 'exit').mockImplementation(code => {
			throw new Error(`exit ${String(code)}`);
		});
	});

	afterEach(() => {
		vi.restoreAllMocks();
		fs.rmSync(configDir, { recursive: true, force: true });
	});

	const register = async (machine: string): Promise<void> => {
		await new FileWorkerDirectoryStore(FileWorkerDirectoryStore.defaultDirectory(configDir)).put({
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
	};

	const run = (...args: string[]): Promise<Command> => {
		const worker = new Command('worker');
		worker.exitOverride();
		registerWorkerSelectCommand(worker, () => configDir, () => peers);
		return worker.parseAsync(['node', 'test', 'select', ...args]);
	};
	const printed = (): string[] => logSpy.mock.calls.map((call: unknown[]) => String(call[0]));
	const errors = (): string => errorSpy.mock.calls.map((call: unknown[]) => String(call[0])).join('\n');

	it('prints the JSON of an online worker', async () => {
		await register('mac-m2');
		peers.set(['mac-m2']);
		await run('sandbox-probe', 'flow-probe', '--json');
		expect(printed()).toEqual(['{"worker":"mac-m2","asleep":false}']);
	});

	it('prints words without --json, and says an offline worker must be woken', async () => {
		await register('mac-m2');
		peers.set([], ['mac-m2']);
		await run('sandbox-probe', 'flow-probe');
		expect(printed()).toEqual(['worker: mac-m2 (asleep: ask machine to wake it before sending the request)']);
	});

	it('--exclude is repeatable and skips the machines', async () => {
		await register('a');
		await register('b');
		await register('c');
		peers.set(['a', 'b', 'c']);
		await run('sandbox-probe', 'flow-probe', '--exclude', 'a', '--exclude', 'b', '--json');
		expect(printed()).toEqual(['{"worker":"c","asleep":false}']);
	});

	it('answers pending with exit 0 (no exit call)', async () => {
		await register('mac-m2');
		peers.set(['mac-m2']);
		await run('other-flow', 'flow-probe', '--json');
		expect(printed()).toEqual(['{"pending":true,"reason":"no registered worker can run other-flow in flow-probe"}']);
		expect(process.exit).not.toHaveBeenCalled();
	});

	it('exits 1 with a fix when the directory is empty', async () => {
		await expect(run('sandbox-probe', 'flow-probe', '--json')).rejects.toThrow('exit 1');
		expect(errors()).toMatch(/no worker announced itself yet.*requests\.collectWorkers/);
		expect(printed()).toEqual([]);
	});

	it('exits 1 with the reason when machine cannot say who is online', async () => {
		await register('mac-m2');
		peers.failure = new Error('Cannot read the peers from "machine list --json". Fix: run it by hand');
		await expect(run('sandbox-probe', 'flow-probe', '--json')).rejects.toThrow('exit 1');
		expect(errors()).toContain('Cannot read the peers');
		expect(printed()).toEqual([]);
	});

	it.each([
		['no argument', []],
		['no project', ['sandbox-probe']],
		['a blank flow', [' ', 'flow-probe']],
		['a blank --exclude', ['sandbox-probe', 'flow-probe', '--exclude', ' ']],
	])('exits 2 with the usage on %s', async (_name, args) => {
		await expect(run(...args)).rejects.toThrow('exit 2');
		expect(errors()).toContain('Usage: flow worker select <flow> <project>');
	});
});
