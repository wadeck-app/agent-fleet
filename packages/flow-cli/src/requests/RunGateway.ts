import type { ResultStatus } from './ResultDocument.js';

export interface RunStartRequest {
	flow: string;
	project: string;
	params: Record<string, string>;
	requester: string;
	/** Idempotency key: the same requestId must never produce a second run. */
	requestId: string;
	ref?: Record<string, unknown> | undefined;
}

export interface RunEnd {
	status: Exclude<ResultStatus, 'refused'>;
	lastError?: string;
	outputs?: Record<string, string>;
}

export type RunStatus = { state: 'running' } | { state: 'ended'; end: RunEnd } | { state: 'unknown' };

/** The worker's run engine (the daemon). */
export interface RunGateway {
	/** Throws `RunStartError` for unknown flow, unknown project or missing input; any other error means "try again later". */
	start(request: RunStartRequest): Promise<{ executionId: string }>;
	awaitEnd(executionId: string): Promise<RunEnd>;
	/** For recovery after a restart; `unknown` when the run is not known any more. */
	statusOf(executionId: string): Promise<RunStatus>;
}
