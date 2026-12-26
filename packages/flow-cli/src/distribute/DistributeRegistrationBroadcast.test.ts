import { beforeEach, describe, expect, it } from 'vitest';

import { InMemoryAnnouncementStateStore } from '../requests/InMemoryAnnouncementStateStore.js';
import { MachineCli } from '../requests/MachineCli.js';
import { FakeProcessRunner } from '../requests/testing/FakeProcessRunner.js';
import { WorkerDocuments } from '../requests/WorkerDocuments.js';
import { DistributeRegistrationBroadcast } from './DistributeRegistrationBroadcast.js';

const registration = (flow = 'build') =>
	WorkerDocuments.registration({ machine: 'mac', version: '1.0', flows: [{ flow, project: 'app' }], registeredAt: '2026-12-25T10:00:00Z' });

describe('DistributeRegistrationBroadcast', () => {
	let runner: FakeProcessRunner;
	let state: InMemoryAnnouncementStateStore;
	let logs: string[];
	let broadcast: DistributeRegistrationBroadcast;

	beforeEach(() => {
		runner = new FakeProcessRunner();
		state = new InMemoryAnnouncementStateStore();
		logs = [];
		broadcast = new DistributeRegistrationBroadcast(new MachineCli(runner), state, (_level, message) => logs.push(message), () => new Date('2026-12-25T10:00:05Z'));
	});

	it('proposes one replicated register command with the registration on stdin', async () => {
		runner.answer(0, 'done (entry 4)\n');
		expect(await broadcast.send(registration())).toEqual({ complete: true });
		expect(runner.runs).toEqual([
			{
				program: 'machine',
				args: ['distribute', '--stdin', '--', '<@flow-apply>', 'register', '--machine', 'mac', '--schema', '1', '--stdin'],
				stdin: JSON.stringify({ version: '1.0', flows: [{ flow: 'build', project: 'app' }] }),
			},
		]);
		expect(state.current?.proposedAt).toBe('2026-12-25T10:00:05.000Z');
		expect(logs.join('\n')).toMatch(/done \(entry 4\)/);
	});

	it('does not propose the same content twice, even with another date', async () => {
		runner.answer(0, 'queued as x; waiting');
		await broadcast.send(registration());
		await broadcast.send({ ...registration(), registeredAt: '2026-12-26T00:00:00Z' });
		expect(runner.runs).toHaveLength(1);
	});

	it('proposes again when the content changed', async () => {
		runner.answer(0, 'done').answer(0, 'done');
		await broadcast.send(registration('build'));
		await broadcast.send(registration('test'));
		expect(runner.runs).toHaveLength(2);
	});

	it('throws with a fix on exit 1 and keeps no state, so the next call retries', async () => {
		runner.answer(1, '', 'daemon not running');
		await expect(broadcast.send(registration())).rejects.toThrow(/daemon not running.*Fix:.*machine status/s);
		expect(state.current).toBeUndefined();
	});

	it('exit 2 tells to update machine', async () => {
		runner.answer(2, '', 'unknown command');
		await expect(broadcast.send(registration())).rejects.toThrow(/machine cli update/);
	});

	it('keeps the own fix of machine', async () => {
		runner.answer(1, '', 'refused. Fix: ask a peer to allow it');
		await expect(broadcast.send(registration())).rejects.toThrow(/Fix: ask a peer to allow it$/);
	});

	it('withdraw proposes the unregister without stdin and forgets the state', async () => {
		runner.answer(0, 'done').answer(0, 'done');
		await broadcast.send(registration());
		await broadcast.withdraw('mac');
		expect(runner.runs[1]).toEqual({ program: 'machine', args: ['distribute', '--', '<@flow-apply>', 'unregister', '--machine', 'mac', '--schema', '1'], stdin: undefined });
		expect(state.current).toBeUndefined();
	});

	it('withdraw rejects on failure and keeps the state', async () => {
		runner.answer(0, 'done').answer(1, '', 'down');
		await broadcast.send(registration());
		await expect(broadcast.withdraw('mac')).rejects.toThrow(/Fix:/);
		expect(state.current).toBeDefined();
	});
});
