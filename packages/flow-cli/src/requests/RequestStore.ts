import type { FlowRequest } from './RequestDocument.js';
import type { FlowResult } from './ResultDocument.js';

/** received -> running(executionId) -> finished(result) -> delivered. */
export type RequestRecord =
	| { state: 'received'; request: FlowRequest }
	| { state: 'running'; request: FlowRequest; executionId: string }
	| { state: 'finished'; request: FlowRequest; result: FlowResult }
	| { state: 'delivered'; request: FlowRequest; result: FlowResult };

export type FinishedRecord = Extract<RequestRecord, { state: 'finished' }>;
export type RunningRecord = Extract<RequestRecord, { state: 'running' }>;

/** Durable record per requestId: the idempotency memory of the worker. `put` replaces the record whole. */
export interface RequestStore {
	get(requestId: string): Promise<RequestRecord | undefined>;
	put(record: RequestRecord): Promise<void>;
	list(): Promise<RequestRecord[]>;
}
