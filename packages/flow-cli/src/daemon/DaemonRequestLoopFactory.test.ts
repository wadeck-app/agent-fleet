import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ProcessRunner } from '../cli/commands/NodeProcessRunner.js';
import type { DaemonRunGatewayPorts } from '../requests/DaemonRunGateway.js';
import { InMemoryRequestStore } from '../requests/InMemoryRequestStore.js';
import { DaemonRequestLoopFactory, type DaemonRequestLoopDeps } from './DaemonRequestLoopFactory.js';

describe('DaemonRequestLoopFactory', () => {
	const run = vi.fn<ProcessRunner['run']>();
	const log = vi.fn();

	const makeDeps = (settings: Partial<DaemonRequestLoopDeps['settings']> = {}): DaemonRequestLoopDeps => ({
		settings: { enabled: true, workerName: 'mac-m2', pollSeconds: 30, storeDir: undefined, ...settings },
		configDir: '/nonexistent-flow-config',
		processRunner: { run },
		gatewayPorts: {} as DaemonRunGatewayPorts,
		now: () => new Date('2026-12-25T12:00:00.000Z'),
		log,
		store: new InMemoryRequestStore(),
	});

	beforeEach(() => {
		vi.useFakeTimers();
		run.mockReset();
		log.mockReset();
		run.mockResolvedValue({ exitCode: 0, stdout: '{"messages":[]}', stderr: '' });
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	it('builds a loop that reads the machine inbox for flow-request documents, then every poll period', async () => {
		const runner = DaemonRequestLoopFactory.create(makeDeps({ pollSeconds: 5 }));
		runner.start();
		await vi.advanceTimersByTimeAsync(0);
		expect(run).toHaveBeenCalledTimes(1);
		expect(run).toHaveBeenCalledWith('machine', ['inbox', '--topic', 'flow-request', '--json'], undefined);

		await vi.advanceTimersByTimeAsync(5000);
		expect(run).toHaveBeenCalledTimes(2);
		await runner.stop();
		expect(log).not.toHaveBeenCalled();
	});

	it('keeps the daemon alive when machine cannot be started: logged, retried', async () => {
		run.mockRejectedValue(new Error('spawn machine ENOENT'));
		const runner = DaemonRequestLoopFactory.create(makeDeps({ pollSeconds: 5 }));
		runner.start();
		await vi.advanceTimersByTimeAsync(5000);

		expect(log).toHaveBeenCalledWith('error', expect.stringContaining('spawn machine ENOENT'));
		expect(run).toHaveBeenCalledTimes(2);
		await runner.stop();
	});

	it.each([
		['disabled', { enabled: false }],
		['without a worker name', { workerName: undefined }],
	])('refuses to build the loop when %s', (_name, settings) => {
		expect(() => DaemonRequestLoopFactory.create(makeDeps(settings))).toThrow('Fix: set both in config.yml');
	});
});
