import { CARRIER_ARGS, type CarrierCli } from './CarrierCli.js';
import type { PeerOnlineState, PeerState } from '../requests/PeerOnlineState.js';

const LIST_ARGS = CARRIER_ARGS.listPeers();
const EXCERPT_LENGTH = 200;

/**
 * Peers from `machine list --json`. A peer is online only when `reachable.state` is `direct`; a peer without a `reachable`
 * entry (not probed yet) is not online. This machine (`self`, absent from `peers`) is always online: it is the one answering.
 * Output that is not the expected JSON throws: guessing would route requests wrongly.
 */
export class DistributePeerOnlineState implements PeerOnlineState {
	constructor(private readonly carrier: CarrierCli) {}

	async peers(): Promise<PeerState[]> {
		const outcome = await this.carrier.run(LIST_ARGS);
		if (outcome.exitCode !== 0) {
			throw this.carrier.failure(LIST_ARGS, outcome);
		}
		return this.parse(outcome.stdout);
	}

	private parse(stdout: string): PeerState[] {
		const excerpt = stdout.length > EXCERPT_LENGTH ? `${stdout.slice(0, EXCERPT_LENGTH)}...` : stdout;
		const fail = (reason: string): Error =>
			new Error(
				`Cannot read the peers from "${this.carrier.commandText(LIST_ARGS)}": ${reason}. Output: ${JSON.stringify(excerpt)}. ` +
					'Fix: run the command by hand; if the output is as expected, update flow-cli to the version that matches this machine CLI.'
			);
		let value: unknown;
		try {
			value = JSON.parse(stdout);
		} catch (error) {
			throw fail(`not valid JSON (${String(error)})`);
		}
		const peers = (value as { peers?: unknown } | null)?.peers;
		if (!Array.isArray(peers)) {
			throw fail('no "peers" array');
		}
		const states = peers.map((item: unknown, index): PeerState => {
			const peer = (item ?? {}) as { name?: unknown; reachable?: unknown };
			if (typeof peer.name !== 'string' || peer.name === '') {
				throw fail(`"peers[${String(index)}].name" is not a non-empty string`);
			}
			if (peer.reachable === undefined) {
				return { name: peer.name, online: false };
			}
			const reachable = peer.reachable as { state?: unknown } | null;
			if (reachable === null || typeof reachable !== 'object' || typeof reachable.state !== 'string') {
				throw fail(`"peers[${String(index)}].reachable.state" is not a string`);
			}
			return {
				name: peer.name,
				online: reachable.state === 'direct',
			};
		});
		const selfName = (value as { self?: { name?: unknown } | null }).self?.name;
		if (typeof selfName === 'string' && selfName !== '' && !states.some(state => state.name === selfName)) {
			states.push({ name: selfName, online: true });
		}
		return states;
	}
}
