import type { RunEnd, RunGateway, RunStartRequest, RunStatus } from '../RunGateway.js';

/**
 * Fake daemon. Idempotent on requestId like the real one must be: a second `start` with the same key returns the same
 * executionId. `journal` receives `start:<requestId>`.
 */
export class FakeRunGateway implements RunGateway {
	readonly startCalls: RunStartRequest[] = [];
	/** Distinct runs created. */
	readonly runs = new Map<string, string>();
	startError: Error | undefined;
	private readonly ends = new Map<string, RunEnd>();
	private readonly waiters = new Map<string, Array<(end: RunEnd) => void>>();

	constructor(private readonly journal?: string[]) {}

	async start(request: RunStartRequest): Promise<{ executionId: string }> {
		this.journal?.push(`start:${request.requestId}`);
		this.startCalls.push(request);
		if (this.startError !== undefined) {
			throw this.startError;
		}
		let executionId = this.runs.get(request.requestId);
		if (executionId === undefined) {
			executionId = `exec-${this.runs.size + 1}`;
			this.runs.set(request.requestId, executionId);
		}
		return { executionId };
	}

	awaitEnd(executionId: string): Promise<RunEnd> {
		const end = this.ends.get(executionId);
		if (end !== undefined) {
			return Promise.resolve(end);
		}
		return new Promise(resolve => {
			this.waiters.set(executionId, [...(this.waiters.get(executionId) ?? []), resolve]);
		});
	}

	async statusOf(executionId: string): Promise<RunStatus> {
		const end = this.ends.get(executionId);
		if (end !== undefined) {
			return { state: 'ended', end };
		}
		return [...this.runs.values()].includes(executionId) ? { state: 'running' } : { state: 'unknown' };
	}

	/** Test control: the run ends now. */
	end(executionId: string, end: RunEnd): void {
		this.ends.set(executionId, end);
		for (const resolve of this.waiters.get(executionId) ?? []) {
			resolve(end);
		}
		this.waiters.delete(executionId);
	}

	/** Test control: the waiting side died (worker restart); the runs themselves go on. */
	disconnectWaiters(): void {
		this.waiters.clear();
	}

	/** Test control: the daemon lost this run (e.g. history wiped). */
	forget(executionId: string): void {
		for (const [requestId, id] of this.runs) {
			if (id === executionId) {
				this.runs.delete(requestId);
			}
		}
		this.ends.delete(executionId);
	}
}
