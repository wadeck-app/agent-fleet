import { getErrorMessage } from 'shared-common/utils/getErrorMessage';
import type { WebSocket } from 'ws';

import { WORKER_FEATURE_RUN_EVENTS } from '../ipc/Protocol';
import type { LogWriter } from '../storage/LogWriter';
import { raceWithTimeout } from './BoundedWait.js';
import type { WorkerAssignmentSupervisor } from './WorkerAssignmentSupervisor.js';
import type { WorkerRegistry } from './WorkerRegistry.js';
import type { WorkerTypeInstances } from './WorkerTypeInstances.js';

/** Settings of the run-end feature (`worker.runEventsEnabled`, `worker.ackTimeoutSeconds`). */
export interface RunEndSettings {
	/** Kill switch: false means nothing is sent, nothing is awaited and the run's workspace is released at once. */
	enabled: boolean;
	/** Bound of each wait: the served workers settling, then their acknowledgements. */
	ackTimeoutMs: number;
}

/** What `begin` hands back: finishing the run's end, then running what must wait for it. */
export interface PendingRunEnd {
	/**
	 * Waits (bounded) for the served workers to settle, tells them the run ended, waits (bounded) for their
	 * acknowledgement, then runs `afterAck`. Never rejects: a wait that expires is reported and `afterAck` still runs,
	 * because holding a workspace for ever is worse than releasing it under a worker that did not answer.
	 */
	finish(afterAck: () => Promise<void>): Promise<void>;
}

/** Whoever owns the worker-type instance of a source: told, once per source, when a run its workers served ended. */
export type RunEndedListener = Pick<WorkerTypeInstances, 'notifyRunEnded'>;

/** A worker that must be told, with what an error about it has to name. */
interface Recipient {
	ws: WebSocket;
	workerId: string;
	sourceId: string | undefined;
}

interface Run {
	executionId: string;
	reason: 'completed' | 'failed' | 'daemon_stopping';
	/** Still-connected workers that declared run-events and were handed a step of the run. */
	recipients: Recipient[];
	/** Sources of the workers handed a step, fixed when the run ended: a worker that left is still owed its cleanup. */
	sourceIds: string[];
	/** Set once run_end went out: resolves when every delivered worker answered, left, or the timeout expired. */
	acknowledged?: Promise<void>;
	/** Ends the settle wait early (the daemon is stopping). */
	interruptSettle?: () => void;
}

interface PendingAcks {
	awaiting: Set<WebSocket>;
	check: () => void;
}

/**
 * Tells the workers that served a run that it ended, and holds back what must wait for them (releasing the run's
 * workspace) until they confirmed or a bounded wait expired.
 *
 * Only workers that declared `run-events` AND were handed a step of the run are told; everyone else sees no change on
 * the wire. A run ends while siblings may still execute (a terminal failure ends it at once), so the served workers are
 * first given a bounded time to settle: after the bound `run_end` goes out with a sibling possibly still running, and its
 * result is dropped as ever.
 *
 * On daemon stop {@link announceDaemonStop} sends `run_end(daemon_stopping)` for every run still in progress, once, and
 * waits for the acknowledgements within ONE timeout, however many runs and workers there are. The sockets of workers
 * the daemon did not create are closed by the shutdown hook right after the notice is written, so for them the wait ends
 * as soon as the close is seen: the acknowledgement wait on stop mainly covers workers the daemon created. The notice
 * itself is always written before the close.
 */
export class RunEndCoordinator {
	private readonly running = new Map<string, Run>();
	private readonly pendingAcks = new Map<string, PendingAcks>();
	/** Runs the stop already told, so ending them afterwards does not tell them again. */
	private readonly announcedByStop = new Set<string>();
	/**
	 * Runs being finished, from `begin` until their follow-up (the workspace release) is over. The run is already gone
	 * from the execution registry during that time, so this is what says the daemon still has work.
	 */
	private readonly finishing = new Set<Promise<void>>();
	/**
	 * Runs from `begin` until their acknowledgement wait is over (acknowledged, timed out, or failed): what keeps the
	 * machine awake after the run left the execution registry. Not the workspace release that follows.
	 */
	private readonly awaitingEnd = new Set<string>();
	private awaitingEndListener: ((count: number) => void) | undefined;
	private stopping: Promise<void> | undefined;

	constructor(
		private readonly registry: Pick<WorkerRegistry, 'describe' | 'sendToRunWorkers'>,
		private readonly supervisor: Pick<
			WorkerAssignmentSupervisor,
			'servedWorkers' | 'servedExecutions' | 'awaitSettled'
		>,
		private readonly logWriter: Pick<LogWriter, 'writeExecution'>,
		private readonly settings: RunEndSettings,
		private readonly listener?: RunEndedListener
	) {}

	/**
	 * Decides, for a run that is ending, whether anyone has to be told. Must be called BEFORE the supervisor forgets the
	 * run (it reads which workers served it).
	 *
	 * @returns undefined when nobody has to be told (switched off, no worker that served the run declared run-events, or
	 *          the daemon stop already told them): the caller then proceeds exactly as it always did.
	 */
	begin(executionId: string, reason: 'completed' | 'failed'): PendingRunEnd | undefined {
		if (!this.settings.enabled || this.announcedByStop.has(executionId)) {
			return undefined;
		}
		const recipients = this.recipientsOf(executionId);
		if (recipients.length === 0) {
			return undefined;
		}
		const run: Run = { executionId, reason, recipients, sourceIds: sourcesOf(recipients) };
		this.running.set(executionId, run);
		this.setAwaitingEnd(executionId, true);
		return {
			finish: afterAck => {
				const finished = this.finish(run, afterAck);
				this.finishing.add(finished);
				void finished.then(() => this.finishing.delete(finished));
				return finished;
			},
		};
	}

	/**
	 * Calls the listener with the number of runs between `begin` and the end of their acknowledgement wait, after every
	 * change. One listener: a second call is a wiring mistake and throws.
	 */
	onAwaitingEndChange(listener: (count: number) => void): void {
		if (this.awaitingEndListener !== undefined) {
			throw new Error('RunEndCoordinator.onAwaitingEndChange: a listener is already registered.');
		}
		this.awaitingEndListener = listener;
	}

	private setAwaitingEnd(executionId: string, awaiting: boolean): void {
		const before = this.awaitingEnd.size;
		if (awaiting) {
			this.awaitingEnd.add(executionId);
		} else {
			this.awaitingEnd.delete(executionId);
		}
		if (this.awaitingEnd.size !== before) {
			this.awaitingEndListener?.(this.awaitingEnd.size);
		}
	}

	/**
	 * Whether a run-end is still in progress: settling, waiting for acknowledgements, or releasing the workspace. The
	 * daemon must not call itself idle then, or exit and cut the release off.
	 */
	hasPending(): boolean {
		return this.running.size > 0 || this.finishing.size > 0;
	}

	/** A worker acknowledged `run_end`. An ack nobody waits for is reported and dropped. */
	handleAck(ws: WebSocket, executionId: string): void {
		const pending = this.pendingAcks.get(executionId);
		if (pending?.awaiting.delete(ws) !== true) {
			this.logWriter.writeExecution(
				executionId,
				'Ignored a run_end_ack nobody was waiting for (unknown run, a worker that was not asked, or already acknowledged or timed out).',
				'warning'
			);
			return;
		}
		const workerId = this.registry.describe(ws)?.workerId ?? 'unknown worker';
		this.logWriter.writeExecution(executionId, `run_end_ack received: execution ${executionId} from ${workerId}`, 'info');
		pending.check();
	}

	/** A worker's connection closed: it can no longer be told anything nor be waited for. */
	workerGone(ws: WebSocket): void {
		for (const run of this.running.values()) {
			run.recipients = run.recipients.filter(recipient => recipient.ws !== ws);
		}
		for (const pending of this.pendingAcks.values()) {
			if (pending.awaiting.delete(ws)) {
				pending.check();
			}
		}
	}

	/**
	 * Tells the workers of every run still in progress that the daemon is stopping, before their sockets close.
	 *
	 * Idempotent: the shutdown hook can run twice, and the second call sends nothing and returns the same wait. The
	 * stopping flag is set before anything is sent. Never rejects.
	 */
	announceDaemonStop(): Promise<void> {
		if (this.stopping !== undefined) {
			return this.stopping;
		}
		this.stopping = this.settings.enabled ? this.announceAll() : Promise.resolve();
		return this.stopping;
	}

	private announceAll(): Promise<void> {
		const waits: Promise<void>[] = [];
		// A run being finished is told now instead of after its settle wait; the wait it already started is shared.
		for (const run of this.running.values()) {
			run.interruptSettle?.();
			this.announcedByStop.add(run.executionId);
			waits.push(this.announce(run, 'daemon_stopping'));
		}
		for (const executionId of this.supervisor.servedExecutions()) {
			if (this.running.has(executionId)) {
				continue;
			}
			const recipients = this.recipientsOf(executionId);
			if (recipients.length === 0) {
				continue;
			}
			this.announcedByStop.add(executionId);
			const run: Run = { executionId, reason: 'daemon_stopping', recipients, sourceIds: sourcesOf(recipients) };
			waits.push(this.announce(run, 'daemon_stopping'));
		}
		// Also the runs already ending: their settle, ack AND workspace release, which the exit would otherwise cut off.
		waits.push(...this.finishing);
		return Promise.all(waits).then(() => undefined);
	}

	private recipientsOf(executionId: string): Recipient[] {
		const recipients: Recipient[] = [];
		for (const ws of this.supervisor.servedWorkers(executionId)) {
			const worker = this.registry.describe(ws);
			if (worker?.features.includes(WORKER_FEATURE_RUN_EVENTS) === true) {
				recipients.push({ ws, workerId: worker.workerId, sourceId: worker.sourceId });
			}
		}
		return recipients;
	}

	private async finish(run: Run, afterAck: () => Promise<void>): Promise<void> {
		try {
			await this.settle(run);
			await this.announce(run, run.reason);
		} catch (err) {
			this.reportError(run.executionId, `run_end handling failed: ${describe(err)}`);
		} finally {
			this.running.delete(run.executionId);
			this.setAwaitingEnd(run.executionId, false);
		}
		try {
			await afterAck();
		} catch (err) {
			this.reportError(run.executionId, `what follows the end of the run failed: ${describe(err)}`);
		}
	}

	/** Gives the served workers a bounded time to hold nothing of the run any more. */
	private async settle(run: Run): Promise<void> {
		const wait = this.supervisor.awaitSettled(
			run.executionId,
			run.recipients.map(recipient => recipient.ws)
		);
		const interrupted = new Promise<void>(resolve => {
			run.interruptSettle = resolve;
		});
		const outcome = await raceWithTimeout(Promise.race([wait.done, interrupted]), this.settings.ackTimeoutMs);
		wait.cancel();
		if (outcome === 'timeout') {
			this.logWriter.writeExecution(
				run.executionId,
				`run_end settle wait expired after ${String(this.settings.ackTimeoutMs)} ms: execution ${run.executionId}, workers [${run.recipients.map(recipient => recipient.workerId).join(', ')}]`,
				'warning'
			);
			this.logWriter.writeExecution(
				run.executionId,
				`Worker(s) ${run.recipients.map(describeRecipient).join(', ')} still hold steps of this run after ${seconds(this.settings.ackTimeoutMs)}s; telling them the run ended anyway. In-flight steps may still report after run_end; their results are dropped.`,
				'warning'
			);
		}
	}

	/** Sends run_end (once per run) and waits for the delivered workers' acknowledgements, bounded. */
	private announce(run: Run, reason: Run['reason']): Promise<void> {
		run.acknowledged ??= this.sendAndAwait(run, reason).then(() => this.notifyWorkerTypes(run, reason));
		return run.acknowledged;
	}

	/**
	 * Tells the worker-type instance of each source that served the run, in parallel, after the acknowledgements.
	 * Never rejects and never waits longer than the ack timeout: a plugin that fails or hangs is reported, and the
	 * workspace is released anyway.
	 */
	private async notifyWorkerTypes(run: Run, reason: Run['reason']): Promise<void> {
		const { listener } = this;
		if (listener === undefined) {
			return;
		}
		await Promise.all(
			run.sourceIds.map(async sourceId => {
				const { executionId } = run;
				const hook = listener.notifyRunEnded(sourceId, { executionId, reason }).catch((err: unknown) => {
					this.reportError(
						executionId,
						`the worker type of source "${sourceId}" failed on the end of execution ${executionId} (${reason}): ${describe(err)}. ` +
							'Whatever it holds for this run (for example a sandbox) may be left behind: remove it by hand.'
					);
				});
				if ((await raceWithTimeout(hook, this.settings.ackTimeoutMs)) === 'timeout') {
					this.reportError(
						executionId,
						`the worker type of source "${sourceId}" did not finish handling the end of execution ${executionId} (${reason}) within ${seconds(this.settings.ackTimeoutMs)}s. ` +
							"The run's workspace is released anyway, so whatever it holds for this run (for example a sandbox) may be left behind: remove it by hand. " +
							'If it needs longer, raise worker.ackTimeoutSeconds in config.yml (maximum 120).'
					);
				}
			})
		);
	}

	private async sendAndAwait(run: Run, reason: Run['reason']): Promise<void> {
		const { executionId } = run;
		const delivered = this.registry.sendToRunWorkers(
			run.recipients.map(recipient => recipient.ws),
			{ type: 'run_end', executionId, reason }
		);
		// A worker the message could not be written to is not waited for: it cannot answer.
		const awaiting = new Set(delivered);
		if (awaiting.size === 0) {
			return;
		}
		const told = run.recipients.filter(recipient => awaiting.has(recipient.ws));
		let check: () => void = () => {};
		const allAnswered = new Promise<void>(resolve => {
			check = () => {
				if (awaiting.size === 0) {
					resolve();
				}
			};
		});
		this.pendingAcks.set(executionId, { awaiting, check });
		try {
			const outcome = await raceWithTimeout(allAnswered, this.settings.ackTimeoutMs);
			if (outcome === 'timeout') {
				const silent = told.filter(r => awaiting.has(r.ws));
				this.logWriter.writeExecution(
					executionId,
					`run_end ack wait expired after ${String(this.settings.ackTimeoutMs)} ms: execution ${executionId}, workers [${silent.map(r => r.workerId).join(', ')}]`,
					'warning'
				);
				for (const recipient of told.filter(r => awaiting.has(r.ws))) {
					this.reportError(
						executionId,
						`${describeRecipient(recipient)} did not acknowledge run_end (${reason}) for execution ${executionId} within ${seconds(this.settings.ackTimeoutMs)}s. ` +
							`The run's workspace is released anyway, so whatever that worker still holds for this run (for example a sandbox) may be left behind: ` +
							`remove it by hand, or restart that worker. If it needs longer to clean up, raise worker.ackTimeoutSeconds in config.yml (maximum 120).`
					);
				}
			}
		} finally {
			this.pendingAcks.delete(executionId);
		}
	}

	private reportError(executionId: string, message: string): void {
		this.logWriter.writeExecution(executionId, message, 'error');
		process.stderr.write(`[RunEndCoordinator] execution ${executionId}: ${message}\n`);
	}
}

/** The distinct sources of the workers, in first-seen order; a worker with no source has nothing to notify. */
function sourcesOf(recipients: Recipient[]): string[] {
	return [
		...new Set(recipients.flatMap(recipient => (recipient.sourceId === undefined ? [] : [recipient.sourceId]))),
	];
}

function describeRecipient(recipient: Recipient): string {
	return `worker ${recipient.workerId} (source ${recipient.sourceId ?? 'unknown'})`;
}

function seconds(ms: number): string {
	return String(Math.round(ms / 1000));
}

function describe(err: unknown): string {
	return getErrorMessage(err);
}

/** The coordinator's settings from the daemon's `worker.*` config (already range-checked by the loader). */
export function runEndSettingsOf(worker: { runEventsEnabled: boolean; ackTimeoutSeconds: number }): RunEndSettings {
	return { enabled: worker.runEventsEnabled, ackTimeoutMs: worker.ackTimeoutSeconds * 1000 };
}
