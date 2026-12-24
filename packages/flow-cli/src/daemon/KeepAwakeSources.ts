import type { KeepAwake } from './KeepAwake.js';

/**
 * The one place that feeds the keep-awake: running executions (registry) plus runs still awaiting their `run_end` ack
 * (RunEndCoordinator), so the hold lasts until the last run is fully over. Both listeners are single, hence this fan-in.
 */
export class KeepAwakeSources {
	private running = 0;
	private awaitingRunEnd = 0;

	constructor(private readonly keepAwake: KeepAwake) {}

	/** @param count executions that are running and not paused. */
	setRunning(count: number): void {
		this.running = count;
		this.push();
	}

	/** @param count runs between the start of their end and the end of their acknowledgement wait. */
	setAwaitingRunEnd(count: number): void {
		this.awaitingRunEnd = count;
		this.push();
	}

	dispose(): void {
		this.keepAwake.dispose();
	}

	private push(): void {
		this.keepAwake.setActiveCount(this.running + this.awaitingRunEnd);
	}
}
