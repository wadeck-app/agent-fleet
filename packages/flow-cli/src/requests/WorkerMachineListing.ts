import { onlineNames, type PeerOnlineState } from './PeerOnlineState.js';
import type { WorkerDirectoryStore, WorkerEntry } from './WorkerDirectoryStore.js';

/** The lines of `flow worker list --machines` (docs/flow-worker-directory.md), pure. */
export class WorkerMachineListing {
	/**
	 * One line per registered machine, ordered by name.
	 * @throws Error when no machine is registered (nothing was ever received).
	 */
	static lines(directory: WorkerEntry[], online: ReadonlySet<string>, now: Date): string[] {
		if (directory.length === 0) {
			throw new Error('no worker is registered yet; check that requests.enabled is true on the workers and that the alias and the allow-set of "flow distribute" are signed on every machine (flow distribute check, docs/flow-distribute.md)');
		}
		const sorted = [...directory].sort((a, b) => a.machine.localeCompare(b.machine));
		const width = Math.max(...sorted.map(entry => entry.machine.length));
		return sorted.map(entry => `${entry.machine.padEnd(width)}  ${WorkerMachineListing.state(entry, online, now)}`);
	}

	/** Reads the store and the peers, then {@link lines}. */
	static async read(store: WorkerDirectoryStore, peers: PeerOnlineState, now: Date): Promise<string[]> {
		const directory = await store.list();
		// An empty directory has its own message: do not ask machine for nothing.
		const online = directory.length === 0 ? new Set<string>() : onlineNames(await peers.peers());
		return WorkerMachineListing.lines(directory, online, now);
	}

	private static state(entry: WorkerEntry, online: ReadonlySet<string>, now: Date): string {
		if (online.has(entry.machine)) {
			return 'registered, online';
		}
		const age = WorkerMachineListing.age(now.getTime() - Date.parse(entry.registration.registeredAt));
		return `registered, offline (last registration ${age} ago)`;
	}

	private static age(milliseconds: number): string {
		const seconds = Math.max(0, Math.floor(milliseconds / 1000));
		if (seconds < 60) {
			return `${String(seconds)} s`;
		}
		const minutes = Math.floor(seconds / 60);
		if (minutes < 60) {
			return `${String(minutes)} min`;
		}
		const hours = Math.floor(minutes / 60);
		return hours < 48 ? `${String(hours)} h` : `${String(Math.floor(hours / 24))} d`;
	}
}
