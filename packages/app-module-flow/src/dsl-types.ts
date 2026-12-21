// Response types of the `$type: http` sources of the dsl-views (`response: <TypeName>`, read by `app-core-cli check`).
// Each type is derived from the route code that builds the answer, so a field renamed there breaks the build here.
// A page of one record has two answers on the same route: the record, or the not-found notice (NotFoundNotice.ts,
// HTTP 200, `found: false`). The types below are flat: every field of both answers, optional, plus `found`.
import type { ExecutionLogsView, FlowQueryService } from 'flow-core';

import type { toExecutionDetailRow, toExecutionRow, toFlowRow } from './backend/ExecutionDisplay.js';
import type { LogMessageDisplay } from './backend/LogMessageDisplay.js';
import type { LogStepRow, TimelineEntryFields } from './backend/LogTimeline.js';
import type { NotFoundNotice } from './backend/NotFoundNotice.js';

export type { RunDigest } from 'flow-core';

/** The not-found notice without its discriminator, which every flat type below redeclares as a plain boolean. */
type NoticeFields = Partial<Omit<NotFoundNotice, 'found'>>;

/** A DataTable row prop takes `Record<string, unknown>[]`: an interface has no index signature, the mapped copy of it has. */
type Row<T> = { [K in keyof T]: T[K] };

type Awaitable<F extends (...args: never[]) => unknown> = Awaited<ReturnType<F>>;

/** One node of an extension slot answer (`/api/slots/<slot>`): a DSL component, rendered as is. */
export interface SlotNode {
	$type: string;
	[prop: string]: unknown;
}

/** What `GET /api/slots/<slot>` answers: the nodes the modules contributed, in order. */
export type SlotNodes = SlotNode[];

/** `GET /executions` (ExecutionRoutes.ts). */
export interface ExecutionListResponse {
	items: ReturnType<typeof toExecutionRow>[];
	total: number;
	/** Execution files that could not be read. */
	skipped: number;
	limit: number;
	offset: number;
	emptyMessage: string;
	countLabel: string;
}

/** `GET /flows` (ExecutionRoutes.ts). */
export interface FlowListResponse {
	flows: ReturnType<typeof toFlowRow>[];
	total: number;
	caption: string;
}

/** `GET /executions/:id` (ExecutionRoutes.ts): the run, or the not-found notice. */
export type ExecutionDetailResponse = Partial<ReturnType<typeof toExecutionDetailRow>> &
	NoticeFields & {
		found: boolean;
		/** Recorded inputs and outputs of the steps, as text. */
		ioText?: string;
	};

/** One line of the logs of a run, once the timeline fields and the display fields are added (ExecutionLogRoutes.ts). */
export type ExecutionLogEntry = Row<
	ExecutionLogsView['entries'][number] & LogMessageDisplay & TimelineEntryFields & { id: string }
>;

/** `GET /executions/:id/logs` (ExecutionLogRoutes.ts): the lines of a run, or the not-found notice. */
export type ExecutionLogsResponse = Partial<Omit<ExecutionLogsView, 'entries' | 'steps'>> &
	NoticeFields & {
		found: boolean;
		entries?: ExecutionLogEntry[];
		steps?: LogStepRow[];
		runDurationMs?: number;
		limit?: number;
		offset?: number;
		stepOptions?: { value: string; label: string }[];
		hasRecordedOutput?: boolean;
		notice?: string;
		hasNotice?: boolean;
	};

/** `GET /logs` (LogRoutes.ts): the tail of one day of the daemon log. */
export type DaemonLogResponse = Row<ReturnType<FlowQueryService['readLogs']> & { date: string }>;

/** `GET /plugins` (PluginRoutes.ts). */
export interface PluginListResponse {
	plugins: Row<ReturnType<FlowQueryService['listPlugins']>[number]>[];
}

/** `GET /plugins/:id` (PluginRoutes.ts): the plugin, or the not-found notice. */
export type PluginDetailResponse = Partial<ReturnType<FlowQueryService['describePlugin']>> &
	NoticeFields & {
		found: boolean;
		optionRows?: { name: string; description: string }[];
	};

type WorkerList = Awaitable<FlowQueryService['listWorkers']>;

/** `GET /workers` (WorkerRoutes.ts). */
export type WorkerListResponse = Omit<WorkerList, 'workers'> & {
	workers: Row<WorkerList['workers'][number] & { origin: string }>[];
};

type RecentWorker = Row<Awaitable<FlowQueryService['listRecentWorkers']>[number]>;

/** `GET /workers/recent` (WorkerRoutes.ts). */
export interface RecentWorkerListResponse {
	recent: RecentWorker[];
	count: number;
}

type WorkerLogs = Awaitable<FlowQueryService['readWorkerLogs']>['logs'];

/** `GET /workers/:workerId/logs` (WorkerRoutes.ts): the log of a worker, or the not-found notice. */
export type WorkerLogResponse = Partial<Omit<WorkerLogs, 'lines'>> &
	NoticeFields & {
		found: boolean;
		lines?: string[];
		text?: string;
		lineCount?: number;
		requestedLines?: number;
		hasLines?: boolean;
		lacksLines?: boolean;
		hasReason?: boolean;
		live?: boolean;
		/** One row, for a DataTable. */
		summary?: {
			workerId: string;
			state: string;
			heldBy: string;
			pid: number | string;
			version: string;
			sourceId: string;
			origin: string;
			hasUserInterface: boolean | string;
			sizeBytes: number;
			lastWritten: string;
		}[];
	};
