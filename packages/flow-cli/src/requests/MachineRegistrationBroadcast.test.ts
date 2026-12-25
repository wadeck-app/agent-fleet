import { beforeEach, describe, expect, it, vi } from 'vitest';

import { InMemoryAnnouncementStateStore } from './InMemoryAnnouncementStateStore.js';
import { MachineCli } from './MachineCli.js';
import { MachineRegistrationBroadcast } from './MachineRegistrationBroadcast.js';
import { FakePeerOnlineState } from './testing/FakePeerOnlineState.js';
import { FakeProcessRunner } from './testing/FakeProcessRunner.js';
import { WorkerDocuments } from './WorkerDocuments.js';

const registration = (registeredAt = '2026-12-25T11:00:00Z', version = '1') =>
	WorkerDocuments.registration({ machine: 'mac-m2', version, flows: [{ flow: 'f', project: 'p' }], registeredAt });

describe('MachineRegistrationBroadcast', () => {
	let runner: FakeProcessRunner;
	let peers: FakePeerOnlineState;
	let state: InMemoryAnnouncementStateStore;
	const log = vi.fn();
	const make = (): MachineRegistrationBroadcast => new MachineRegistrationBroadcast(new MachineCli(runner), peers, state, log);
	const sentTo = (): string[] => runner.runs.map(run => run.args[1] ?? '');

	beforeEach(() => {
		runner = new FakeProcessRunner();
		peers = new FakePeerOnlineState();
		state = new InMemoryAnnouncementStateStore();
		log.mockReset();
	});

	it('sends the document on stdin to every peer, with one key, no --wake, and is complete', async () => {
		peers.set(['a'], ['b']);
		runner.answer(0).answer(0);
		const outcome = await make().send(registration());

		expect(outcome).toEqual({ complete: true });
		expect(runner.runs.map(run => run.args)).toEqual([
			['send', 'a', 'worker-registration', '--stdin', '--key', 'worker-registration-mac-m2-2026-12-25T11:00:00Z', '--json'],
			['send', 'b', 'worker-registration', '--stdin', '--key', 'worker-registration-mac-m2-2026-12-25T11:00:00Z', '--json'],
		]);
		expect(runner.runs[0]?.stdin).toBe(JSON.stringify(registration()));
	});

	it('sends only to the peers that do not have the current content yet, with the date kept', async () => {
		peers.set(['a']);
		runner.answer(0);
		await make().send(registration());
		peers.set(['a', 'c']);
		runner.answer(0);
		await make().send(registration('2026-12-25T12:00:00Z'));

		expect(sentTo()).toEqual(['a', 'c']);
		expect(runner.runs[1]?.args).toContain('worker-registration-mac-m2-2026-12-25T11:00:00Z');
	});

	it('sends to every peer again when the content changed', async () => {
		peers.set(['a']);
		runner.answer(0).answer(0);
		await make().send(registration());
		await make().send(registration('2026-12-25T12:00:00Z', '2'));

		expect(sentTo()).toEqual(['a', 'a']);
	});

	it('logs a failing peer, still sends to the others, and retries it at the next call', async () => {
		peers.set(['a', 'b']);
		runner.answer(2, '', 'unknown peer').answer(0);
		const broadcast = make();
		expect(await broadcast.send(registration())).toEqual({ complete: false });
		expect(log).toHaveBeenCalledWith('error', expect.stringMatching(/Cannot send the registration to a: .*unknown peer.*Fix:/));

		runner.answer(0);
		expect(await broadcast.send(registration())).toEqual({ complete: true });
		expect(sentTo()).toEqual(['a', 'b', 'a']);
	});

	it('counts exit 1 (waiting in the machine outbox) as sent', async () => {
		peers.set(['a']);
		runner.answer(1, '', 'peer asleep');
		expect(await make().send(registration())).toEqual({ complete: true });
		expect(log).toHaveBeenCalledWith('info', expect.stringContaining('peer asleep'));
	});

	it('skips a peer that is not on this network, names it once, and is not complete', async () => {
		peers.set(['a'], [], ['far']);
		runner.answer(0);
		const broadcast = make();
		expect(await broadcast.send(registration())).toEqual({ complete: false });
		expect(await broadcast.send(registration())).toEqual({ complete: false });

		expect(sentTo()).toEqual(['a']);
		expect(log.mock.calls.filter(([, message]) => String(message).includes('far'))).toHaveLength(1);
	});

	it('refuses a peer name that machine would read as an option, without running machine', async () => {
		peers.set(['--help']);
		expect(await make().send(registration())).toEqual({ complete: false });
		expect(runner.runs).toEqual([]);
		expect(log).toHaveBeenCalledWith('error', expect.stringContaining('Fix: rename the machine'));
	});

	it('rejects when the peers cannot be listed', async () => {
		peers.failure = new Error('machine list failed');
		await expect(make().send(registration())).rejects.toThrow('machine list failed');
	});
});
