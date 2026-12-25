import { beforeEach, describe, expect, it } from 'vitest';

import { MachineCli } from './MachineCli.js';
import { MachinePeerOnlineState } from './MachinePeerOnlineState.js';
import { onlineNames } from './PeerOnlineState.js';
import { FakeProcessRunner } from './testing/FakeProcessRunner.js';

describe('MachinePeerOnlineState', () => {
	let runner: FakeProcessRunner;
	const make = (): MachinePeerOnlineState => new MachinePeerOnlineState(new MachineCli(runner));
	const list = (peers: unknown[]): string => JSON.stringify({ peers });

	beforeEach(() => {
		runner = new FakeProcessRunner();
	});

	it('runs "machine list --json"', async () => {
		runner.answer(0, list([]));
		await make().peers();
		expect(runner.runs).toEqual([{ program: 'machine', args: ['list', '--json'], stdin: undefined }]);
	});

	it('is online only for the direct state', async () => {
		runner.answer(
			0,
			list([
				{ name: 'a', reachable: { state: 'direct' } },
				{ name: 'b', reachable: { state: 'not-direct', cause: 'no answer' } },
				{ name: 'c', reachable: { state: 'something-new' } },
				{ name: 'd' },
			])
		);
		const peers = await make().peers();
		expect(peers.map(peer => [peer.name, peer.online])).toEqual([
			['a', true],
			['b', false],
			['c', false],
			['d', false],
		]);
		expect([...onlineNames(peers)]).toEqual(['a']);
	});

	it('flags a peer that is not on this network, from the cause or the text', async () => {
		runner.answer(
			0,
			list([
				{ name: 'a', reachable: { state: 'not-direct', cause: 'not on this network (pinned in: home)' } },
				{ name: 'b', reachable: { state: 'not-direct', text: 'Not on this network (pinned in: home)' } },
				{ name: 'c', reachable: { state: 'not-direct', cause: 'timeout' } },
			])
		);
		expect((await make().peers()).map(peer => peer.offNetwork)).toEqual([true, true, false]);
	});

	it.each([
		['text that is not JSON', 'not json'],
		['JSON without peers', '{"self":{}}'],
		['a peer without a name', '{"peers":[{"reachable":{"state":"direct"}}]}'],
		['a reachable without a state', '{"peers":[{"name":"a","reachable":{}}]}'],
	])('throws with the output and a fix on %s', async (_name, stdout) => {
		runner.answer(0, stdout);
		await expect(make().peers()).rejects.toThrow(/Cannot read the peers from "machine list --json".*Output: .*Fix:/s);
	});

	it('throws with the stderr and a fix when machine fails', async () => {
		runner.answer(2, '', 'not enrolled');
		await expect(make().peers()).rejects.toThrow(/not enrolled.*Fix:/);
	});

	it('throws when machine cannot be started', async () => {
		runner.reject(new Error('spawn machine ENOENT'));
		await expect(make().peers()).rejects.toThrow('spawn machine ENOENT');
	});
});
