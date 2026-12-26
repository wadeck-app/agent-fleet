import type { AnnouncementState, AnnouncementStateStore } from './AnnouncementStateStore.js';

/** Test double of the announcement state store. */
export class InMemoryAnnouncementStateStore implements AnnouncementStateStore {
	current: AnnouncementState | undefined;

	async load(): Promise<AnnouncementState | undefined> {
		return this.current === undefined ? undefined : structuredClone(this.current);
	}

	async save(state: AnnouncementState): Promise<void> {
		this.current = structuredClone(state);
	}

	async clear(): Promise<void> {
		this.current = undefined;
	}
}
