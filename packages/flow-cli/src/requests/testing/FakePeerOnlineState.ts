import type { PeerOnlineState, PeerState } from '../PeerOnlineState.js';

/** Fake peer state: `current` is the peer list; `failure` makes `peers()` reject. */
export class FakePeerOnlineState implements PeerOnlineState {
	current: PeerState[] = [];
	failure: Error | undefined;

	/** Replaces the list: names in `online` are online, names in `offline` are not. */
	set(online: string[], offline: string[] = []): this {
		this.current = [...online.map(name => ({ name, online: true })), ...offline.map(name => ({ name, online: false }))];
		return this;
	}

	async peers(): Promise<PeerState[]> {
		if (this.failure !== undefined) {
			throw this.failure;
		}
		return structuredClone(this.current);
	}
}
