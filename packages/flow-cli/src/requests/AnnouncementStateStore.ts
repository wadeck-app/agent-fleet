/** What this worker last proposed to the replicated log: the registration content (hash) and the date it was proposed. */
export interface AnnouncementState {
	contentHash: string;
	/** ISO 8601 UTC, informational: when the proposal was accepted by `machine`. */
	proposedAt: string;
}

/** Durable home of {@link AnnouncementState}: a restart must not propose again a registration the log already holds. */
export interface AnnouncementStateStore {
	load(): Promise<AnnouncementState | undefined>;
	save(state: AnnouncementState): Promise<void>;
	/** Forgets the state: the next registration is proposed even if its content is the one proposed before (after an unregister). */
	clear(): Promise<void>;
}
