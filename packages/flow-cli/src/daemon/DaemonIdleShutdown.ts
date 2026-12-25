import { writeDaemonLog } from './DaemonLog.js';
import type { DaemonRuntime } from './DaemonRuntime.js';

/**
 * Grace period between the idle condition becoming true and the daemon actually stopping.
 *
 * `flow run` auto-starts the daemon, then dials it over IPC to submit the "run" command --
 * that is a separate connect-and-send round trip, not instant. A worker's own `'ready'`
 * message (e.g. a stale external worker reconnecting, or a daemon-forked source answering)
 * can land in that window and find the queue genuinely empty, because the run has not been
 * enqueued into `commandHandler` yet. Reacting immediately then stops the daemon before the
 * command it was started for ever arrives, leaving that execution stuck at `status: "queued"`
 * forever. 1s is well above the sub-150ms window observed in practice while costing nothing
 * once the daemon is actually idle -- it only delays a shutdown that was never time-critical.
 */
export const SHUTDOWN_GRACE_MS = 1_000;

/**
 * How often the daemon asks itself whether it is idle, independently of any worker message.
 *
 * Idleness used to be examined only when a worker message arrived, so a daemon that no worker ever contacted (a run
 * refused before dispatch, `flow start` and nothing after) was never asked and lived until someone killed it. Thirty
 * seconds is well past the window in which the client that started the daemon sends its first command, which is what
 * SHUTDOWN_GRACE_MS alone could not cover, and short enough that a leftover daemon is gone within the minute.
 */
export const IDLE_WATCHDOG_INTERVAL_MS = 30_000;

/** Decides when the daemon has nothing left to do and stops it, after a grace period. */
export class DaemonIdleShutdown {
	/** checkShutdown() can be re-entered (e.g. a worker's own close event fires while
	 * its socket is also being torn down by this same shutdown): without this guard
	 * the idle-stop log line and the stop would both run twice. */
	private shuttingDown = false;
	/** Commands admitted by {@link admit} that have not returned yet. */
	private commandsInFlight = 0;
	/** Pending debounced shutdown (SHUTDOWN_GRACE_MS), or none scheduled. */
	private pendingShutdown: ReturnType<typeof setTimeout> | undefined;
	/** Periodic idleness check, or none until startWatchdog(). */
	private watchdog: ReturnType<typeof setInterval> | undefined;

	constructor(
		private readonly logsDir: string,
		private readonly runtime: () => DaemonRuntime,
		/** Stops the periodic work that must not outlive the decision to stop. */
		private readonly stopPeriodicWork: () => void,
		private readonly stopDaemon: () => Promise<void>,
		/** FLOW_DAEMON_NO_IDLE_STOP=1: idleness never stops the daemon (no check, no grace stop, no watchdog). */
		private readonly idleStopDisabled = false,
		/** Why it is disabled, for the log line. */
		private readonly disabledBecause = 'FLOW_DAEMON_NO_IDLE_STOP=1'
	) {}

	/**
	 * Starts looking for idleness on a timer, in addition to the worker-message triggers.
	 *
	 * The timer is unref'd: it must never be what keeps the process alive. Silent while busy; `checkShutdown()` logs
	 * the idle decision itself.
	 *
	 * @throws when already started: two timers would double every decision.
	 */
	startWatchdog(intervalMs: number): void {
		if (this.idleStopDisabled) {
			writeDaemonLog(
				this.logsDir,
				'info',
				`idle shutdown disabled by ${this.disabledBecause}: the daemon only stops on flow stop, an update or a signal`
			);
			return;
		}
		if (this.watchdog !== undefined) {
			throw new Error('The idle watchdog is already running; startWatchdog() must be called once per daemon.');
		}
		this.watchdog = setInterval(() => this.checkShutdown(), intervalMs);
		this.watchdog.unref();
	}

	/** Cancels the watchdog and any shutdown already scheduled. Called from the shutdown hook, so every stop path runs it. */
	dispose(): void {
		if (this.watchdog !== undefined) {
			clearInterval(this.watchdog);
			this.watchdog = undefined;
		}
		if (this.pendingShutdown !== undefined) {
			clearTimeout(this.pendingShutdown);
			this.pendingShutdown = undefined;
		}
	}

	/** The daemon decided to stop: it accepts nothing new, whatever the port file still says for a moment. */
	get isStopping(): boolean {
		return this.shuttingDown;
	}

	/**
	 * Runs a command the daemon must not stop under, or refuses it when the daemon already decided to stop.
	 *
	 * Between the stop decision and the closing of the listener a client can still connect; a run accepted then is lost
	 * with the daemon. And while an admitted command is between "received" and "queued", nothing looks active yet: it is
	 * counted here so {@link isIdle} says no, and the stop is skipped on recheck.
	 *
	 * @param refusal what to answer when stopping; `work` is not called then.
	 */
	async admit<T>(work: () => Promise<T> | T, refusal: () => T): Promise<T> {
		if (this.shuttingDown) {
			return refusal();
		}
		this.commandsInFlight++;
		try {
			return await work();
		} finally {
			this.commandsInFlight--;
		}
	}

	isIdle(): boolean {
		const { commandHandler, workerRegistry } = this.runtime();
		return (
			this.commandsInFlight === 0 &&
			commandHandler.isQueueEmpty() &&
			!commandHandler.hasActiveExecutions() &&
			!workerRegistry.hasBusyWorkers() &&
			// A failed-on-unanswered-intervention execution is kept alive specifically so a
			// later `flow resume` can re-dispatch it (CommandHandler.handleResume) -- that only
			// works against this same daemon process's in-memory scheduler/context state, so
			// idle-exit must not tear it down just because nothing is queued or running right
			// this second.
			!commandHandler.hasResumableInterventions() &&
			// A finished run is no longer an active execution while its workers settle and ack and its workspace is
			// released; exiting then would cut the release off.
			!commandHandler.hasPendingRunEnds() &&
			// A run waiting for a workspace has no scheduler yet but is held by the daemon; stopping (or restarting for an update)
			// would leave it unstarted until the next start.
			!commandHandler.hasWaitingRuns()
		);
	}

	/**
	 * One-line snapshot of every `isIdle()` input, for the idle-exit diagnostic log entries
	 * below -- see `CommandHandler.describeIdleState()` for why this exists.
	 */
	private diagnosticSnapshot(): string {
		const { commandHandler, workerRegistry } = this.runtime();
		return `${commandHandler.describeIdleState()} liveWorkers=${String(workerRegistry.liveCount)} idleWorkers=${String(workerRegistry.idleCount)}`;
	}

	/**
	 * Looks idle right now and schedules the actual stop after SHUTDOWN_GRACE_MS, rather than
	 * stopping synchronously -- see SHUTDOWN_GRACE_MS for why. The grace period re-checks
	 * idleness itself when it elapses, so nothing here needs to notice "something changed" and
	 * cancel early: a run that lands late simply finds the daemon still up and makes the
	 * recheck below see activity, at which point the schedule is dropped without acting.
	 */
	checkShutdown(): void {
		if (this.idleStopDisabled || this.shuttingDown) {
			return;
		}
		if (!this.isIdle()) {
			if (this.pendingShutdown !== undefined) {
				clearTimeout(this.pendingShutdown);
				this.pendingShutdown = undefined;
				writeDaemonLog(
					this.logsDir,
					'info',
					`Idle shutdown cancelled, no longer idle (${this.diagnosticSnapshot()})`
				);
			}
			return;
		}
		// already scheduled
		if (this.pendingShutdown !== undefined) {
			return;
		}
		writeDaemonLog(
			this.logsDir,
			'info',
			`Idle detected, scheduling shutdown in ${String(SHUTDOWN_GRACE_MS)}ms (${this.diagnosticSnapshot()})`
		);
		this.pendingShutdown = setTimeout(() => {
			this.pendingShutdown = undefined;
			this.stopIfStillIdle();
		}, SHUTDOWN_GRACE_MS);
	}

	private stopIfStillIdle(): void {
		if (this.idleStopDisabled || this.shuttingDown) {
			return;
		}
		if (!this.isIdle()) {
			writeDaemonLog(this.logsDir, 'info', `Idle shutdown skipped on recheck (${this.diagnosticSnapshot()})`);
			return;
		}
		this.shuttingDown = true;
		const { workerRegistry, commandHandler, wsServer } = this.runtime();
		// Only the workers this daemon forked are told to exit. A worker the user
		// launched in a terminal must survive an idle period: it is registered, not
		// owned (D#51), and telling it to exit is what made `flow worker` unusable
		// (D#48).
		workerRegistry.broadcastToEphemeral({ type: 'done' });
		// Their sockets are still closed, or the daemon could never exit: an open
		// WebSocket keeps the event loop alive, leaving an orphan process holding no
		// port file. The worker re-registers once a daemon is available again.
		workerRegistry.disconnectExternal();
		// Nothing queued for later may outlive the decision to stop: a pending dispatch
		// re-check would run against a closed listener.
		commandHandler.stopBackgroundWork();
		// Nothing is executing at this point, so a sweep would only run against a torn-down handler.
		this.stopPeriodicWork();
		// The update-check timer is cleared by the onShutdown hook, which fires for every stop()
		// path -- including the stop('idle') call just below.
		wsServer.close();
		writeDaemonLog(
			this.logsDir,
			'info',
			`Daemon stopped (idle) (pid ${String(process.pid)}) (${this.diagnosticSnapshot()})`
		);
		void this.stopDaemon();
	}
}
