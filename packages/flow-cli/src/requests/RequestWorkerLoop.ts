import { getBareErrorMessage } from 'shared-common/utils/getBareErrorMessage';

import { RequestDocument, type FlowRequest } from './RequestDocument.js';
import { RequestRejectedError } from './RequestRejectedError.js';
import type { InboxDocument, RequestInbox } from './RequestInbox.js';
import type { FinishedRecord, RequestRecord, RequestStore, RunningRecord } from './RequestStore.js';
import { ResultDocument, type ResultStatus } from './ResultDocument.js';
import type { ResultOutbox } from './ResultOutbox.js';
import type { RunEnd, RunGateway } from './RunGateway.js';
import { RunStartError } from './RunStartError.js';

export type RequestLog = (level: 'info' | 'error', message: string) => void;

export interface RequestWorkerLoopOptions {
	inbox: RequestInbox;
	outbox: ResultOutbox;
	gateway: RunGateway;
	store: RequestStore;
	/** Worker machine name, reported as `by`. */
	workerName: string;
	now: () => Date;
	log: RequestLog;
}

/**
 * Turns request documents into runs and results, at most one run per requestId.
 *
 * Order guarantees: the request is saved BEFORE it is acked; the run starts with the requestId as idempotency key; a
 * result is stored BEFORE it is sent and marked delivered only AFTER the send succeeded. Any failure is logged with cause
 * and fix and retried by the next `process()`.
 *
 * `process()` never throws for one bad request. Call it periodically; it also resumes whatever the store says is pending.
 */
export class RequestWorkerLoop {
	/** requestId -> task waiting for the run end, then storing and sending the result. */
	private readonly inFlight = new Map<string, Promise<void>>();
	private serial: Promise<unknown> = Promise.resolve();

	constructor(private readonly options: RequestWorkerLoopOptions) {}

	process(): Promise<void> {
		return this.exclusive(async () => {
			await this.resumeAll();
			let documents: InboxDocument[];
			try {
				documents = await this.options.inbox.next();
			} catch (error) {
				this.logFailure('Cannot read the request inbox', error, 'check that the inbox is reachable; the next process() retries');
				return;
			}
			for (const document of documents) {
				await this.handleDocument(document);
			}
		});
	}

	/** After a restart: resend finished-not-delivered results, resume running ones, restart nothing twice. */
	recover(): Promise<void> {
		return this.exclusive(() => this.resumeAll());
	}

	/** Resolves when no run is being waited on any more (tests, graceful stop). */
	async idle(): Promise<void> {
		while (this.inFlight.size > 0) {
			await Promise.allSettled([...this.inFlight.values()]);
		}
	}

	private exclusive(task: () => Promise<void>): Promise<void> {
		const run = this.serial.then(task);
		this.serial = run.catch(() => undefined);
		return run;
	}

	private async resumeAll(): Promise<void> {
		let records: RequestRecord[];
		try {
			records = await this.options.store.list();
		} catch (error) {
			this.logFailure('Cannot read the request store', error, 'check the store directory and its permissions; pending requests are not resumed until it is readable');
			return;
		}
		for (const listed of records) {
			// A run may have ended since the listing: work from the current record.
			const record = (await this.options.store.get(listed.request.requestId)) ?? listed;
			await this.advance(record, false);
		}
	}

	private async handleDocument(document: InboxDocument): Promise<void> {
		try {
			let request: FlowRequest;
			try {
				request = RequestDocument.parse(document.raw);
			} catch (error) {
				if (!(error instanceof RequestRejectedError)) {
					throw error;
				}
				await this.refuseInvalid(document, error);
				return;
			}
			await this.accept(document, request);
		} catch (error) {
			this.logFailure(`Document ${document.handle} not handled`, error, 'it stays in the inbox and is retried by the next process()');
		}
	}

	private async refuseInvalid(document: InboxDocument, error: RequestRejectedError): Promise<void> {
		if (error.requestId === undefined) {
			this.options.log('error', `Document ${document.handle} dropped, no result can be sent because it has no readable requestId: ${error.reason} Fix: ${error.fix}`);
			await this.options.inbox.ack(document.handle);
			return;
		}
		const result = ResultDocument.build({
			requestId: error.requestId,
			status: 'refused',
			comment: `${error.reason} Fix: ${error.fix}`,
			by: this.options.workerName,
			finishedAt: this.options.now().toISOString(),
		});
		await this.options.outbox.send({ peer: document.peer, result });
		await this.options.inbox.ack(document.handle);
		this.options.log('info', `Request ${error.requestId} refused: ${error.reason}`);
	}

	private async accept(document: InboxDocument, request: FlowRequest): Promise<void> {
		const existing = await this.options.store.get(request.requestId);
		if (existing === undefined) {
			const record: RequestRecord = { state: 'received', request, peer: document.peer };
			await this.options.store.put(record);
			await this.options.inbox.ack(document.handle);
			this.options.log('info', `Request ${request.requestId} received from ${document.peer}: flow ${request.flow} of project ${request.project}`);
			await this.advance(record, false);
			return;
		}
		await this.options.inbox.ack(document.handle);
		if (JSON.stringify(existing.request) !== JSON.stringify(request)) {
			this.options.log(
				'error',
				`Request ${request.requestId} was received again with different content; the first one is kept and no second run starts. Fix: use a new requestId for a different request.`,
			);
		} else {
			this.options.log('info', `Request ${request.requestId} is a duplicate (state ${existing.state}); no second run starts.`);
		}
		await this.advance(existing, true);
	}

	/** Moves a record one step forward as far as possible. Never throws: failures are logged and retried later. */
	private async advance(record: RequestRecord, resendDelivered: boolean): Promise<void> {
		const requestId = record.request.requestId;
		if (this.inFlight.has(requestId)) {
			return;
		}
		try {
			switch (record.state) {
				case 'received':
					await this.startRun(record.request, record.peer);
					return;
				case 'running':
					await this.resumeRunning(record);
					return;
				case 'finished':
					await this.deliver(record);
					return;
				case 'delivered':
					if (resendDelivered) {
						await this.options.outbox.send({ peer: record.peer, result: record.result });
					}
					return;
				default:
					throw new Error(`Unknown record state ${String((record as { state: unknown }).state)}`);
			}
		} catch (error) {
			this.logFailure(`Request ${requestId} (state ${record.state}) not advanced`, error, 'it is retried by the next process(); if it persists check the daemon and the outbox');
		}
	}

	private async startRun(request: FlowRequest, peer: string): Promise<void> {
		let started: { executionId: string };
		try {
			started = await this.options.gateway.start({
				flow: request.flow,
				project: request.project,
				params: request.params,
				requester: request.requester,
				requestId: request.requestId,
				ref: request.ref,
			});
		} catch (error) {
			if (error instanceof RunStartError) {
				this.options.log('info', `Request ${request.requestId} refused (${error.kind}): ${error.reason}`);
				await this.finish(request, peer, 'refused', `${error.reason} Fix: ${error.fix}`, undefined);
				return;
			}
			throw error;
		}
		const running: RunningRecord = { state: 'running', request, peer, executionId: started.executionId };
		await this.options.store.put(running);
		this.watch(running);
	}

	private async resumeRunning(record: RunningRecord): Promise<void> {
		const status = await this.options.gateway.statusOf(record.executionId);
		switch (status.state) {
			case 'running':
				this.watch(record);
				return;
			case 'ended':
				await this.finishRun(record, status.end);
				return;
			case 'unknown':
				this.options.log(
					'error',
					`Run ${record.executionId} of request ${record.request.requestId} is unknown to the daemon. It is NOT restarted. Fix: submit the work again with a new requestId if still needed.`,
				);
				await this.finish(
					record.request,
					record.peer,
					'failed',
					`Run ${record.executionId} is unknown to the worker after a restart; it was not restarted, to avoid a second run. Submit again with a new requestId if still needed.`,
					record.executionId,
				);
				return;
			default:
				throw new Error(`Unknown run state ${String((status as { state: unknown }).state)}`);
		}
	}

	private watch(record: RunningRecord): void {
		const requestId = record.request.requestId;
		if (this.inFlight.has(requestId)) {
			return;
		}
		const task = (async (): Promise<void> => {
			try {
				await this.finishRun(record, await this.options.gateway.awaitEnd(record.executionId));
			} catch (error) {
				this.logFailure(`Request ${requestId} (run ${record.executionId}) not finished`, error, 'the next process() resumes it from the store');
			}
		})().finally(() => this.inFlight.delete(requestId));
		this.inFlight.set(requestId, task);
	}

	private async finishRun(record: RunningRecord, end: RunEnd): Promise<void> {
		const executionId = record.executionId;
		switch (end.status) {
			case 'completed':
				await this.finish(record.request, record.peer, 'completed', `Run ${executionId} completed.`, executionId, end.outputs);
				return;
			case 'failed':
				await this.finish(
					record.request,
					record.peer,
					'failed',
					end.lastError ?? `Run ${executionId} failed and reported no error message; see flow history on ${this.options.workerName}.`,
					executionId,
					end.outputs,
				);
				return;
			case 'cancelled':
				await this.finish(record.request, record.peer, 'cancelled', `Run ${executionId} was cancelled.`, executionId, end.outputs);
				return;
			default:
				throw new Error(`Unknown run end status ${String((end as { status: unknown }).status)}`);
		}
	}

	/** Stores the result BEFORE sending it, so a failed send never loses it. */
	private async finish(
		request: FlowRequest,
		peer: string,
		status: ResultStatus,
		comment: string,
		executionId: string | undefined,
		outputs?: Record<string, string>,
	): Promise<void> {
		const result = ResultDocument.build({
			requestId: request.requestId,
			status,
			comment,
			executionId,
			outputs,
			ref: request.ref,
			by: this.options.workerName,
			finishedAt: this.options.now().toISOString(),
		});
		const finished: FinishedRecord = { state: 'finished', request, peer, result };
		await this.options.store.put(finished);
		await this.deliver(finished);
	}

	private async deliver(record: FinishedRecord): Promise<void> {
		await this.options.outbox.send({ peer: record.peer, result: record.result });
		await this.options.store.put({ state: 'delivered', request: record.request, peer: record.peer, result: record.result });
		this.options.log('info', `Result of request ${record.request.requestId} (${record.result.status}) sent to ${record.peer}`);
	}

	private logFailure(what: string, error: unknown, fix: string): void {
		this.options.log('error', `${what}: ${getBareErrorMessage(error)}. Fix: ${fix}.`);
	}
}
