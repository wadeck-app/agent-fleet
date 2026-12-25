/** Sends a worker document to the coordinator machine. Rejects when it cannot be handed over. */
export interface AvailabilityOutbox {
	send(coordinator: string, topic: string, document: object): Promise<void>;
}
