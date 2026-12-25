import type { WorkerDirectoryStore, WorkerEntry } from './WorkerDirectoryStore.js';
import { WorkerSelector } from './WorkerSelector.js';

/** The lines of `flow worker list --machines` (docs/flow-worker-directory.md), pure. */
export class WorkerMachineListing {
	/**
	 * One line per registered machine, ordered by name. Machines only known by a presence are not registered: not listed.
	 * @throws Error when no machine is registered (nothing was ever received).
	 */
	static lines(directory: WorkerEntry[], now: Date, presenceFreshnessSeconds: number): string[] {
		const registered = directory.filter(entry => entry.registration !== undefined).sort((a, b) => a.machine.localeCompare(b.machine));
		if (registered.length === 0) {
			throw new Error('no worker announced itself yet; check requests.coordinator on the workers (and that requests.enabled is true there)');
		}
		const width = Math.max(...registered.map(entry => entry.machine.length));
		return registered.map(entry => `${entry.machine.padEnd(width)}  ${WorkerMachineListing.state(entry, now, presenceFreshnessSeconds)}`);
	}

	/** Reads the store, then {@link lines}. */
	static async read(store: WorkerDirectoryStore, now: Date, presenceFreshnessSeconds: number): Promise<string[]> {
		return WorkerMachineListing.lines(await store.list(), now, presenceFreshnessSeconds);
	}

	private static state(entry: WorkerEntry, now: Date, presenceFreshnessSeconds: number): string {
		const presence = entry.presence;
		if (presence === undefined || !WorkerSelector.isAwake(entry, now, presenceFreshnessSeconds)) {
			const age = WorkerMachineListing.age(now.getTime() - WorkerSelector.lastSeen(entry));
			return `registered, asleep (last seen ${age} ago)`;
		}
		const capacity = entry.registration?.capacity ?? 0;
		const slots = `${String(presence.freeSlots)} of ${String(capacity)} slots`;
		if (presence.freeSlots > 0) {
			return `awake, free (${slots})`;
		}
		return presence.running.length > 0 ? `awake, busy (${slots}, running ${presence.running.join(', ')})` : `awake, busy (${slots})`;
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
