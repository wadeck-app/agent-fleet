/** The entry is wrong or refused by the rule of this machine, the same on every machine: `machine` records it as refused (exit 10), not as a failure. */
export class DistributeRefusal extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'DistributeRefusal';
	}
}

/** The entry was written by a newer flow (unknown schema): `machine` records it as unsupported (exit 75); the fix is to update flow here. */
export class DistributeUnsupported extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'DistributeUnsupported';
	}
}

/** Exit codes `machine distribute` reads from an applier: 0 done, 10 refused, 75 unsupported version (update the tool there), anything else failed. */
export const DISTRIBUTE_EXIT = { done: 0, failed: 1, refused: 10, unsupported: 75 } as const;
