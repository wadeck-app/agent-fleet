import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ProcessRunner } from '../cli/commands/NodeProcessRunner.js';
import type { DaemonRunGatewayPorts } from '../requests/DaemonRunGateway.js';
import { InMemoryAnnouncementStateStore } from '../requests/InMemoryAnnouncementStateStore.js';
import { InMemoryRequestStore } from '../requests/InMemoryRequestStore.js';
import { DaemonRequestLoopFactory, type DaemonRequestLoopDeps } from './DaemonRequestLoopFactory.js';

describe('DaemonRequestLoopFactory', () => {
	const run = vi.fn<ProcessRunner['run']>();
	const log = vi.fn();

	const inboxReads = (): number => run.mock.calls.filter(([, args]) => args[0] === 'inbox').length;
	const distributeCalls = (): string[][] => run.mock.calls.filter(([, args]) => args[0] === 'distribute').map(([, args]) => args);

	const makeDeps = (settings: Partial<DaemonRequestLoopDeps['settings']> = {}): Omit<DaemonRequestLoopDeps, 'transport'> => ({
		settings: { transport: 'distribute', enabled: true, workerName: 'mac-m2', pollSeconds: 30, storeDir: undefined, ...settings },
		configDir: '/nonexistent-flow-config',
		processRunner: { run },
		gatewayPorts: {} as DaemonRunGatewayPorts,
		catalog: { flows: () => Promise.resolve([{ flow: 'sandbox-probe', project: 'flow-probe' }]) },
		version: '1.2.3',
		now: () => new Date('2026-12-25T12:00:00.000Z'),
		log,
		store: new InMemoryRequestStore(),
		announcementStore: new InMemoryAnnouncementStateStore(),
	});

	const build = async (settings: Partial<DaemonRequestLoopDeps['settings']> = {}) => {
		const deps = makeDeps(settings);
		return DaemonRequestLoopFactory.create({ ...deps, transport: await DaemonRequestLoopFactory.openTransport(deps) });
	};

	beforeEach(() => {
		vi.useFakeTimers();
		run.mockReset();
		log.mockReset();
		// `machine distribute` answers "done"; every other command (inbox) answers an empty inbox.
		run.mockImplementation((_program, args) =>
			Promise.resolve(args[0] === 'distribute' ? { exitCode: 0, stdout: 'done (entry 7)\n', stderr: '' } : { exitCode: 0, stdout: '{"messages":[]}', stderr: '' })
		);
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	it('builds a loop that reads the machine inbox for flow-request documents, then every poll period', async () => {
		const runner = await build({ pollSeconds: 5 });
		runner.start();
		await vi.advanceTimersByTimeAsync(0);
		expect(inboxReads()).toBe(1);
		expect(run).toHaveBeenCalledWith('machine', ['inbox', '--topic', 'flow-request', '--json'], undefined);

		await vi.advanceTimersByTimeAsync(5000);
		expect(inboxReads()).toBe(2);
		await runner.stop();
		expect(log).not.toHaveBeenCalledWith('error', expect.anything());
	});

	it('proposes the registration to the replicated log once, and nothing more while it is unchanged', async () => {
		const runner = await build({ pollSeconds: 5 });
		runner.start();
		await vi.advanceTimersByTimeAsync(5000);

		expect(distributeCalls()).toEqual([['distribute', '--stdin', '--', '<@flow-apply>', 'register', '--machine', 'mac-m2', '--schema', '1', '--stdin']]);
		expect(run).toHaveBeenCalledWith('machine', expect.arrayContaining(['register']), { stdin: JSON.stringify({ version: '1.2.3', flows: [{ flow: 'sandbox-probe', project: 'flow-probe' }] }) });
		await runner.stop();
	});

	it('never sends a registration topic message to a peer any more', async () => {
		const runner = await build({ pollSeconds: 5 });
		runner.start();
		await vi.advanceTimersByTimeAsync(5000);

		expect(run.mock.calls.filter(([, args]) => args[0] === 'send' || args.includes('worker-registration'))).toEqual([]);
		await runner.stop();
	});

	it('keeps reading the inbox when machine distribute fails: logged with a fix, proposed again at the next cycle', async () => {
		run.mockImplementation((_program, args) =>
			Promise.resolve(args[0] === 'distribute' ? { exitCode: 1, stdout: '', stderr: 'the daemon is not running' } : { exitCode: 0, stdout: '{"messages":[]}', stderr: '' })
		);
		const runner = await build({ pollSeconds: 5 });
		runner.start();
		await vi.advanceTimersByTimeAsync(5000);

		expect(log).toHaveBeenCalledWith('error', expect.stringMatching(/Availability publication failed:.*the daemon is not running.*Fix:/));
		expect(distributeCalls().filter(args => args.includes('register'))).toHaveLength(2);
		expect(inboxReads()).toBe(2);
		await runner.stop();
	});

	it('keeps the daemon alive when machine cannot be started: logged, retried', async () => {
		run.mockRejectedValue(new Error('spawn machine ENOENT'));
		const runner = await build({ pollSeconds: 5 });
		runner.start();
		await vi.advanceTimersByTimeAsync(5000);

		expect(log).toHaveBeenCalledWith('error', expect.stringContaining('spawn machine ENOENT'));
		await runner.stop();
	});

	it('proposes the unregister of this machine when the loop stops', async () => {
		const runner = await build({ pollSeconds: 5 });
		runner.start();
		await vi.advanceTimersByTimeAsync(0);
		await runner.stop();

		expect(distributeCalls().at(-1)).toEqual(['distribute', '--', '<@flow-apply>', 'unregister', '--machine', 'mac-m2', '--schema', '1']);
	});

	it('logs a failing unregister at stop and still stops', async () => {
		const runner = await build({ pollSeconds: 5 });
		runner.start();
		await vi.advanceTimersByTimeAsync(0);
		run.mockImplementation(() => Promise.resolve({ exitCode: 1, stdout: '', stderr: 'machine is stopping' }));

		await expect(runner.stop()).resolves.toBeUndefined();
		expect(log).toHaveBeenCalledWith('error', expect.stringMatching(/Cannot unregister mac-m2 at stop: .*machine is stopping/));
	});

	it('refuses to build when the worker role is off', async () => {
		await expect(build({ enabled: false })).rejects.toThrow('without requests.enabled');
	});

	it('refuses to build the worker loop without a worker name', async () => {
		await expect(build({ workerName: undefined })).rejects.toThrow('Fix: set it in config.yml');
	});
});
