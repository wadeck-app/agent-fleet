import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ProcessRunner } from '../cli/commands/NodeProcessRunner.js';
import type { DaemonRunGatewayPorts } from '../requests/DaemonRunGateway.js';
import { InMemoryRequestStore } from '../requests/InMemoryRequestStore.js';
import { DaemonRequestLoopFactory, type DaemonRequestLoopDeps } from './DaemonRequestLoopFactory.js';

describe('DaemonRequestLoopFactory', () => {
	const run = vi.fn<ProcessRunner['run']>();
	const log = vi.fn();

	const inboxReads = (): number => run.mock.calls.filter(([, args]) => args[0] === 'inbox').length;
	const sendTopics = (): string[] => run.mock.calls.filter(([, args]) => args[0] === 'send').map(([, args]) => args[2] ?? '');

	const makeDeps = (settings: Partial<DaemonRequestLoopDeps['settings']> = {}): DaemonRequestLoopDeps => ({
		settings: { enabled: true, workerName: 'mac-m2', coordinator: 'thinkcentre', pollSeconds: 30, storeDir: undefined, ...settings },
		configDir: '/nonexistent-flow-config',
		processRunner: { run },
		gatewayPorts: {} as DaemonRunGatewayPorts,
		catalog: { flows: () => Promise.resolve([{ flow: 'sandbox-probe', project: 'flow-probe' }]) },
		capacity: 1,
		version: '1.2.3',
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
		expect(inboxReads()).toBe(1);
		expect(run).toHaveBeenCalledWith('machine', ['inbox', '--topic', 'flow-request', '--json'], undefined);

		await vi.advanceTimersByTimeAsync(5000);
		expect(inboxReads()).toBe(2);
		await runner.stop();
		expect(log).not.toHaveBeenCalledWith('error', expect.anything());
	});

	it('announces the flows then the presence to the coordinator, then the presence alone every cycle', async () => {
		const runner = DaemonRequestLoopFactory.create(makeDeps({ pollSeconds: 5 }));
		runner.start();
		await vi.advanceTimersByTimeAsync(5000);

		expect(sendTopics()).toEqual(['worker-registration', 'worker-presence', 'worker-presence']);
		expect(run).toHaveBeenCalledWith('machine', ['send', 'thinkcentre', 'worker-registration', '--stdin', '--key', expect.stringMatching(/^worker-registration-mac-m2-/), '--json'], {
			stdin: expect.stringContaining('"flow":"sandbox-probe"'),
		});
		await runner.stop();
	});

	it('keeps reading the inbox when the coordinator cannot be reached: logged with a fix', async () => {
		run.mockImplementation((_program, args) =>
			Promise.resolve(args[0] === 'send' ? { exitCode: 2, stdout: '', stderr: 'unknown peer' } : { exitCode: 0, stdout: '{"messages":[]}', stderr: '' })
		);
		const runner = DaemonRequestLoopFactory.create(makeDeps({ pollSeconds: 5 }));
		runner.start();
		await vi.advanceTimersByTimeAsync(5000);

		expect(log).toHaveBeenCalledWith('error', expect.stringMatching(/Availability publication failed.*unknown peer.*Fix: check requests\.coordinator/));
		expect(inboxReads()).toBe(2);
		await runner.stop();
	});

	it('keeps the daemon alive when machine cannot be started: logged, retried', async () => {
		run.mockRejectedValue(new Error('spawn machine ENOENT'));
		const runner = DaemonRequestLoopFactory.create(makeDeps({ pollSeconds: 5 }));
		runner.start();
		await vi.advanceTimersByTimeAsync(5000);

		expect(log).toHaveBeenCalledWith('error', expect.stringContaining('spawn machine ENOENT'));
		expect(inboxReads()).toBe(2);
		await runner.stop();
	});

	it.each([
		['disabled', { enabled: false }],
		['without a worker name', { workerName: undefined }],
		['without a coordinator', { coordinator: undefined }],
	])('refuses to build the loop when %s', (_name, settings) => {
		expect(() => DaemonRequestLoopFactory.create(makeDeps(settings))).toThrow('Fix: set all three in config.yml');
	});
});
