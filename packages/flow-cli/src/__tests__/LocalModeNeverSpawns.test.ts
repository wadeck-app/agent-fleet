import { Command } from 'commander';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ProcessRunner } from '#cli/commands/NodeProcessRunner.js';
import { FileWorkerDirectoryStore } from '#requests/FileWorkerDirectoryStore.js';
import { InMemoryAnnouncementStateStore } from '#requests/InMemoryAnnouncementStateStore.js';
import { InMemoryRequestStore } from '#requests/InMemoryRequestStore.js';
import { registerWorkerListCommand } from '../cli/commands/WorkerListCommand';
import { registerWorkerSelectCommand } from '../cli/commands/WorkerSelectCommand';
import { DaemonRequestLoopFactory } from '../daemon/DaemonRequestLoopFactory.js';
import type { DaemonRunGatewayPorts } from '../requests/DaemonRunGateway.js';

describe('local transport never starts a process', () => {
	let configDir: string;
	let logSpy: ReturnType<typeof vi.spyOn>;
	let errorSpy: ReturnType<typeof vi.spyOn>;
	// Records the calls too: a command catches errors, a rejection alone could go unnoticed.
	const run = vi.fn<ProcessRunner['run']>();
	const runner: ProcessRunner = { run };

	beforeEach(() => {
		configDir = fs.mkdtempSync(path.join(os.tmpdir(), 'local-mode-'));
		fs.writeFileSync(path.join(configDir, 'config.yml'), 'requests:\n  workerName: me\n');
		run.mockReset();
		run.mockImplementation(program => Promise.reject(new Error(`unexpected spawn of ${program}`)));
		logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
		errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
		vi.spyOn(process, 'exit').mockImplementation(code => {
			throw new Error(`exit ${String(code)}`);
		});
	});

	afterEach(() => {
		vi.useRealTimers();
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
				flows: [{ flow: 'probe', project: 'proj' }],
				registeredAt: '2026-12-25T11:00:00Z',
			},
		});
	};

	const invoke = async (...args: string[]): Promise<void> => {
		const worker = new Command('worker');
		worker.exitOverride();
		registerWorkerListCommand(worker, () => configDir, runner);
		registerWorkerSelectCommand(worker, () => configDir, undefined, runner);
		await worker.parseAsync(['node', 'test', ...args]);
	};
	const printed = (): string => logSpy.mock.calls.map((call: unknown[]) => String(call[0])).join('\n');
	const errors = (): string => errorSpy.mock.calls.map((call: unknown[]) => String(call[0])).join('\n');

	it('worker select picks this machine, reported online', async () => {
		await register('me');
		await invoke('select', 'probe', 'proj', '--json');
		expect(printed()).toBe('{"worker":"me","asleep":false}');
		expect(run).not.toHaveBeenCalled();
	});

	it('worker list --machines lists this machine', async () => {
		await register('me');
		await invoke('list', '--machines');
		expect(printed()).toContain('me');
		expect(run).not.toHaveBeenCalled();
	});

	it.each([
		['select', ['select', 'probe', 'proj']],
		['list', ['list', '--machines']],
	])('worker %s fails with the line to add when the directory holds another machine', async (_name, args) => {
		await register('other');
		await expect(invoke(...args)).rejects.toThrow('exit 1');
		expect(errors()).toContain('other');
		expect(errors()).toContain('  transport: distribute');
		expect(errors()).toContain(path.join(configDir, 'config.yml'));
		expect(run).not.toHaveBeenCalled();
	});

	it('the daemon request loop runs, announces nothing and logs no error', async () => {
		vi.useFakeTimers();
		const log = vi.fn();
		const deps = {
			settings: { transport: 'local' as const, enabled: true, workerName: 'me', pollSeconds: 5, storeDir: undefined },
			configDir,
			processRunner: runner,
			now: () => new Date('2026-12-25T12:00:00.000Z'),
			log,
			announcementStore: new InMemoryAnnouncementStateStore(),
		};
		const transport = await DaemonRequestLoopFactory.openTransport(deps);
		const loop = DaemonRequestLoopFactory.create({
			...deps,
			transport,
			gatewayPorts: {} as DaemonRunGatewayPorts,
			catalog: { flows: () => Promise.resolve([{ flow: 'probe', project: 'proj' }]) },
			version: '1.2.3',
			store: new InMemoryRequestStore(),
		});
		loop.start();
		await vi.advanceTimersByTimeAsync(5000);
		await loop.stop();
		await transport.dispose();

		expect(run).not.toHaveBeenCalled();
		expect(log).not.toHaveBeenCalledWith('error', expect.anything());
	});
});
