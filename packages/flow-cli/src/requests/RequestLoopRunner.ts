import type { RequestLog, RequestWorkerLoop } from './RequestWorkerLoop.js';

export interface RequestLoopRunnerOptions {
	loop: Pick<RequestWorkerLoop, 'recover' | 'process'>;
	/** Pause between the end of a cycle and the start of the next one. */
	pollMs: number;
	/** Called after each `process()` (the held requests are then up to date); failures are logged and survived. */
	availability?: { publish(): Promise<void> };
	log: RequestLog;
}

/**
 * Drives a {@link RequestWorkerLoop} from the daemon: `recover()` once, then `process()` right away and after every
 * `pollMs`. The pause starts when a cycle ends, so cycles never overlap. A failing cycle is logged and the next one runs:
 * a broken `machine` must not stop the daemon. Quiet when there is nothing to do: the loop logs requests and results.
 */
export class RequestLoopRunner {
	private timer: ReturnType<typeof setTimeout> | undefined;
	private current: Promise<void> | undefined;
	private started = false;
	private stopped = false;

	constructor(private readonly options: RequestLoopRunnerOptions) {
		if (!Number.isFinite(options.pollMs) || options.pollMs < 1) {
			throw new Error(`RequestLoopRunner pollMs must be at least 1, got ${String(options.pollMs)}.`);
		}
	}

	/** @throws Error when called twice: two timers would double every cycle. */
	start(): void {
		if (this.started) {
			throw new Error('The request loop is already started; start() must be called once per daemon.');
		}
		this.started = true;
		this.current = this.cycle(true);
	}

	/** Ends the polling; resolves when the cycle in progress (if any) is over. A run being waited on is not cancelled. */
	async stop(): Promise<void> {
		this.stopped = true;
		if (this.timer !== undefined) {
			clearTimeout(this.timer);
			this.timer = undefined;
		}
		await this.current;
	}

	private async cycle(first: boolean): Promise<void> {
		if (first) {
			await this.attempt('Cannot recover the pending requests', () => this.options.loop.recover());
		}
		if (this.stopped) {
			return;
		}
		await this.attempt('Request cycle failed', () => this.options.loop.process());
		const availability = this.options.availability;
		if (availability !== undefined && !this.stopped) {
			await this.attempt(
				'Availability publication failed',
				() => availability.publish(),
				'check requests.coordinator (a machine known by "machine") and that every flows.yml of a registered project is readable'
			);
		}
		if (this.stopped) {
			return;
		}
		this.timer = setTimeout(() => {
			this.timer = undefined;
			this.current = this.cycle(false);
		}, this.options.pollMs);
		// Never what keeps the daemon process alive.
		this.timer.unref();
	}

	private async attempt(
		what: string,
		task: () => Promise<void>,
		fix = 'check that the "machine" CLI works ("machine --version") and the request store is readable'
	): Promise<void> {
		try {
			await task();
		} catch (error) {
			const cause = error instanceof Error ? error.message : String(error);
			this.options.log('error', `${what}: ${cause}. Fix: ${fix}; the next cycle retries in ${String(Math.round(this.options.pollMs / 1000))}s.`);
		}
	}
}
