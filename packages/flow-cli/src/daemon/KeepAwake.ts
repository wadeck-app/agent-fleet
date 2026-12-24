/**
 * Holds the machine awake while the daemon has work. `SleepInhibitor` (Linux) and `CaffeinateKeepAwake` (macOS) are the
 * implementations; both log a failure and never throw.
 */
export interface KeepAwake {
	/** @param count what must keep the machine awake (running executions, runs awaiting their end); 0 releases the hold. */
	setActiveCount(count: number): void;
	/** Releases the hold; later counts are ignored. */
	dispose(): void;
}
