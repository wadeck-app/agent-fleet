/** What this worker already told its peers: the registration content (hash), its date, and the peers that have it. */
export interface AnnouncementState {
	contentHash: string;
	registeredAt: string;
	announcedTo: string[];
}

/** Durable home of {@link AnnouncementState}: a restart must not announce again to the peers that already have it. */
export interface AnnouncementStateStore {
	load(): Promise<AnnouncementState | undefined>;
	save(state: AnnouncementState): Promise<void>;
}
