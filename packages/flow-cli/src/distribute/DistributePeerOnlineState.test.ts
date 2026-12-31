import { beforeEach, describe, expect, it } from 'vitest';

import { CarrierCli } from './CarrierCli.js';
import { DistributePeerOnlineState } from './DistributePeerOnlineState.js';
import { onlineNames } from '../requests/PeerOnlineState.js';
import { FakeProcessRunner } from '../requests/testing/FakeProcessRunner.js';

describe('DistributePeerOnlineState', () => {
	let runner: FakeProcessRunner;
	const make = (): DistributePeerOnlineState => new DistributePeerOnlineState(new CarrierCli(runner));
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

	it('this machine (self, absent from peers) is online: seen on mac-m2, which listed itself offline', async () => {
		runner.answer(0, JSON.stringify({ self: { name: 'mac-m2' }, peers: [{ name: 'yoga6', reachable: { state: 'direct' } }] }));
		const peers = await make().peers();
		expect(peers).toEqual([
			{ name: 'yoga6', online: true },
			{ name: 'mac-m2', online: true },
		]);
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
