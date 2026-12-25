export interface PeerState {
	/** The machine name, as known by `machine`. */
	name: string;
	/** Reachable directly right now. Any other state is not online. */
	online: boolean;
	/** `machine` says the peer is pinned on another network than the active one: nothing can be sent to it from here. */
	offNetwork: boolean;
}

/** What `machine` says about the peers of this machine. Rejects with a message and a fix when that cannot be read. */
export interface PeerOnlineState {
	peers(): Promise<PeerState[]>;
}

/** The names of the peers that are online now. */
export function onlineNames(peers: readonly PeerState[]): Set<string> {
	return new Set(peers.filter(peer => peer.online).map(peer => peer.name));
}
