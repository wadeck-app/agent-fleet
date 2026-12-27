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
		runner.answer(0, 'done (entry 1)').answer(0, 'done (entry 2)');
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
		runner.answer(0, 'done (entry 1)').answer(0, 'done (entry 2)');
		await broadcast.send(registration());
		await broadcast.withdraw('mac');
		expect(runner.runs[1]).toEqual({ program: 'machine', args: ['distribute', '--', '<@flow-apply>', 'unregister', '--machine', 'mac', '--schema', '1'], stdin: undefined });
		expect(state.current).toBeUndefined();
	});

	it('withdraw rejects on failure and keeps the state', async () => {
		runner.answer(0, 'done (entry 1)').answer(1, '', 'down');
		await broadcast.send(registration());
		await expect(broadcast.withdraw('mac')).rejects.toThrow(/Fix:/);
		expect(state.current).toBeDefined();
	});

	const refused = 'done (entry 32): refused by the tool: [fail] mac-m2 is registered by 14695579-c70a-44ea-9831-5284c05ea5a2: only that machine can change it.';

	it('an exit-0 "refused by the tool" is a failure with the cause and a fix; nothing is saved, so the next call proposes again', async () => {
		runner.answer(0, refused).answer(0, 'done (entry 33)');
		await expect(broadcast.send(registration())).rejects.toThrow(/refused by the tool: \[fail\] mac-m2 is registered by .*Fix: .*flow distribute check/s);
		expect(state.current).toBeUndefined();
		expect(logs.join('\n')).not.toMatch(/Proposed the registration/);
		await expect(broadcast.send(registration())).resolves.toEqual({ complete: true });
		expect(runner.runs).toHaveLength(2);
	});

	it('real accepted answers with extra lines are accepted and saved (seen on mac-m2)', async () => {
		runner.answer(0, 'done (entry 151)\nnote: [ok] registered mac-m2 with 43 flow(s) at 2026-12-27T08:54:11.000Z (4d88d161).');
		await expect(broadcast.send(registration())).resolves.toEqual({ complete: true });
		expect(state.current).toBeDefined();
		expect(runner.runs).toHaveLength(1);
	});

	it('a pending answer that was queued is accepted', async () => {
		runner.answer(0, 'pending: decided at slot 153, applying here\nqueued as 74843917-eb3b-4767-a2b4-234ceaf22bde; check with: machine distribute result 74843917');
		await expect(broadcast.send(registration())).resolves.toEqual({ complete: true });
		expect(state.current).toBeDefined();
	});

	it('any other exit-0 text is a failure too', async () => {
		runner.answer(0, 'something new');
		await expect(broadcast.send(registration())).rejects.toThrow(/not applied: something new\. Fix:/);
		expect(state.current).toBeUndefined();
	});

	it('withdraw: a refused unregister is thrown (the caller logs it) and the state is kept', async () => {
		runner.answer(0, 'done (entry 1)').answer(0, refused);
		await broadcast.send(registration());
		await expect(broadcast.withdraw('mac')).rejects.toThrow(/refused by the tool/);
		expect(state.current).toBeDefined();
	});
});
