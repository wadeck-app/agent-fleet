import type { FlowRequest } from './RequestDocument.js';
import type { FlowResult } from './ResultDocument.js';

/**
 * received -> running(executionId) -> finished(result) -> delivered.
 * `peer` is the machine that sent the request: the result goes back to it.
 */
export type RequestRecord =
	| { state: 'received'; request: FlowRequest; peer: string }
	| { state: 'running'; request: FlowRequest; peer: string; executionId: string }
	| { state: 'finished'; request: FlowRequest; peer: string; result: FlowResult }
	| { state: 'delivered'; request: FlowRequest; peer: string; result: FlowResult };

export type FinishedRecord = Extract<RequestRecord, { state: 'finished' }>;
export type RunningRecord = Extract<RequestRecord, { state: 'running' }>;

/** Durable record per requestId: the idempotency memory of the worker. `put` replaces the record whole. */
export interface RequestStore {
	get(requestId: string): Promise<RequestRecord | undefined>;
	put(record: RequestRecord): Promise<void>;
	list(): Promise<RequestRecord[]>;
}
