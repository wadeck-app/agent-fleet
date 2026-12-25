import type { PeerOnlineState, PeerState } from '../PeerOnlineState.js';

/** Fake peer state: `current` is the peer list; `failure` makes `peers()` reject. */
export class FakePeerOnlineState implements PeerOnlineState {
	current: PeerState[] = [];
	failure: Error | undefined;

	/** Replaces the list: names in `online` are online, names in `offline` are not, names in `offNetwork` are not on this network. */
	set(online: string[], offline: string[] = [], offNetwork: string[] = []): this {
		this.current = [
			...online.map(name => ({ name, online: true, offNetwork: false })),
			...offline.map(name => ({ name, online: false, offNetwork: false })),
			...offNetwork.map(name => ({ name, online: false, offNetwork: true })),
		];
		return this;
	}

	async peers(): Promise<PeerState[]> {
		if (this.failure !== undefined) {
			throw this.failure;
		}
		return structuredClone(this.current);
	}
}
