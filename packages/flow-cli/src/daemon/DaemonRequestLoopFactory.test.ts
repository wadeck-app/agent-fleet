import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ProcessRunner } from '../cli/commands/NodeProcessRunner.js';
import type { DaemonRunGatewayPorts } from '../requests/DaemonRunGateway.js';
import { InMemoryAnnouncementStateStore } from '../requests/InMemoryAnnouncementStateStore.js';
import { InMemoryRequestStore } from '../requests/InMemoryRequestStore.js';
import { InMemoryWorkerDirectoryStore } from '../requests/InMemoryWorkerDirectoryStore.js';
import { DaemonRequestLoopFactory, type DaemonRequestLoopDeps } from './DaemonRequestLoopFactory.js';

describe('DaemonRequestLoopFactory', () => {
	const run = vi.fn<ProcessRunner['run']>();
	const log = vi.fn();

	const inboxReads = (): number => run.mock.calls.filter(([, args]) => args[0] === 'inbox').length;
	const sendTopics = (): string[] => run.mock.calls.filter(([, args]) => args[0] === 'send').map(([, args]) => args[2] ?? '');

	const makeDeps = (settings: Partial<DaemonRequestLoopDeps['settings']> = {}): DaemonRequestLoopDeps => ({
		settings: { enabled: true, collectWorkers: false, workerName: 'mac-m2', pollSeconds: 30, storeDir: undefined, ...settings },
		configDir: '/nonexistent-flow-config',
		processRunner: { run },
		gatewayPorts: {} as DaemonRunGatewayPorts,
		catalog: { flows: () => Promise.resolve([{ flow: 'sandbox-probe', project: 'flow-probe' }]) },
		version: '1.2.3',
		now: () => new Date('2026-12-25T12:00:00.000Z'),
		log,
		store: new InMemoryRequestStore(),
		directoryStore: new InMemoryWorkerDirectoryStore(),
		announcementStore: new InMemoryAnnouncementStateStore(),
	});

	beforeEach(() => {
		vi.useFakeTimers();
		run.mockReset();
		log.mockReset();
		// `machine list --json` answers one peer that is online; every other command (inbox) answers an empty inbox.
		run.mockImplementation((_program, args) =>
			Promise.resolve(
				args[0] === 'list'
					? { exitCode: 0, stdout: JSON.stringify({ peers: [{ name: 'thinkcentre', reachable: { state: 'direct' } }] }), stderr: '' }
					: { exitCode: 0, stdout: '{"messages":[]}', stderr: '' }
			)
		);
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

	it('announces the flows to every peer once, and nothing more while they are unchanged', async () => {
		const runner = DaemonRequestLoopFactory.create(makeDeps({ pollSeconds: 5 }));
		runner.start();
		await vi.advanceTimersByTimeAsync(5000);

		expect(sendTopics()).toEqual(['worker-registration']);
		expect(run).toHaveBeenCalledWith('machine', ['send', 'thinkcentre', 'worker-registration', '--stdin', '--key', expect.stringMatching(/^worker-registration-mac-m2-/), '--json'], {
			stdin: expect.stringContaining('"flow":"sandbox-probe"'),
		});
		await runner.stop();
	});

	it('keeps reading the inbox when a peer cannot be reached: logged with a fix, retried at the next cycle', async () => {
		run.mockImplementation((_program, args) => {
			if (args[0] === 'list') {
				return Promise.resolve({ exitCode: 0, stdout: JSON.stringify({ peers: [{ name: 'thinkcentre', reachable: { state: 'direct' } }] }), stderr: '' });
			}
			return Promise.resolve(args[0] === 'send' ? { exitCode: 2, stdout: '', stderr: 'unknown peer' } : { exitCode: 0, stdout: '{"messages":[]}', stderr: '' });
		});
		const runner = DaemonRequestLoopFactory.create(makeDeps({ pollSeconds: 5 }));
		runner.start();
		await vi.advanceTimersByTimeAsync(5000);

		expect(log).toHaveBeenCalledWith('error', expect.stringMatching(/Cannot send the registration to thinkcentre.*unknown peer.*Fix:/));
		expect(sendTopics()).toEqual(['worker-registration', 'worker-registration']);
		expect(inboxReads()).toBe(2);
		await runner.stop();
	});

	it('keeps reading the inbox when machine list is unreadable: logged with a fix', async () => {
		run.mockImplementation((_program, args) =>
			Promise.resolve(args[0] === 'list' ? { exitCode: 0, stdout: 'not json', stderr: '' } : { exitCode: 0, stdout: '{"messages":[]}', stderr: '' })
		);
		const runner = DaemonRequestLoopFactory.create(makeDeps({ pollSeconds: 5 }));
		runner.start();
		await vi.advanceTimersByTimeAsync(0);

		expect(log).toHaveBeenCalledWith('error', expect.stringMatching(/Availability publication failed: Cannot read the peers.*Fix:/));
		expect(inboxReads()).toBe(1);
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

	it('collectWorkers alone reads the registration topic every cycle and sends nothing', async () => {
		const runner = DaemonRequestLoopFactory.create(makeDeps({ enabled: false, collectWorkers: true, workerName: undefined, pollSeconds: 5 }));
		runner.start();
		await vi.advanceTimersByTimeAsync(5000);

		const topics = run.mock.calls.filter(([, args]) => args[0] === 'inbox').map(([, args]) => args[2]);
		expect(topics).toEqual(['worker-registration', 'worker-registration']);
		expect(sendTopics()).toEqual([]);
		await runner.stop();
		expect(log).not.toHaveBeenCalledWith('error', expect.anything());
	});

	it('saves the announcements it receives into the directory store', async () => {
		const directoryStore = new InMemoryWorkerDirectoryStore();
		const registration = {
			v: 1,
			kind: 'worker-registration',
			machine: 'mac-m2',
			version: '1.2.3',
			flows: [{ flow: 'sandbox-probe', project: 'flow-probe' }],
			registeredAt: '2026-12-25T11:00:00Z',
		};
		run.mockImplementation((_program, args) => {
			if (args[0] === 'inbox' && args[1] === '--topic' && args[2] === 'worker-registration') {
				const payloadBase64 = Buffer.from(JSON.stringify(registration)).toString('base64');
				return Promise.resolve({ exitCode: 0, stdout: JSON.stringify({ messages: [{ id: 'm1', peer: 'mac-m2', payloadBase64 }] }), stderr: '' });
			}
			return Promise.resolve({ exitCode: 0, stdout: '{"messages":[]}', stderr: '' });
		});
		const runner = DaemonRequestLoopFactory.create({
			...makeDeps({ enabled: false, collectWorkers: true, workerName: undefined }),
			directoryStore,
		});
		runner.start();
		await vi.advanceTimersByTimeAsync(0);

		expect((await directoryStore.get('mac-m2'))?.registration.flows).toEqual(registration.flows);
		expect(run).toHaveBeenCalledWith('machine', ['inbox', 'ack', 'm1'], undefined);
		await runner.stop();
	});

	it('runs both roles in one runner when enabled and collectWorkers are set', async () => {
		const runner = DaemonRequestLoopFactory.create(makeDeps({ collectWorkers: true, pollSeconds: 5 }));
		runner.start();
		await vi.advanceTimersByTimeAsync(0);

		const topics = run.mock.calls.filter(([, args]) => args[0] === 'inbox').map(([, args]) => args[2]);
		expect(topics).toEqual(['flow-request', 'worker-registration']);
		await runner.stop();
	});

	it('refuses to build when neither role is on', () => {
		expect(() => DaemonRequestLoopFactory.create(makeDeps({ enabled: false }))).toThrow('neither requests.enabled (worker) nor requests.collectWorkers');
	});

	it('refuses to build the worker loop without a worker name, even with collectWorkers', () => {
		expect(() => DaemonRequestLoopFactory.create(makeDeps({ collectWorkers: true, workerName: undefined }))).toThrow('Fix: set it in config.yml');
	});
});
