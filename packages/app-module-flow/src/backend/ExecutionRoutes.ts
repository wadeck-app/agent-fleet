import type { ModuleContext } from '@wadeck-app/app-core-sdk';
import {
	DEFAULT_HISTORY_LIMIT,
	DEFAULT_TAIL_CHARS,
	type ExecutionStatus,
	type FlowQueryService,
	InvalidQueryError,
	PAUSED_STATUS,
	type QueryParams,
	RECOVERED_STATUS,
	definitionsDirOf,
	optionalBoolean,
	optionalInteger,
	optionalString,
	readPageOffset,
	readRecordedRetryPolicies,
	renderExecutionDetail,
	stripErrorsForServing,
	stripRecordForServing,
	toExecutionDetail,
	toExecutionSummary,
} from 'flow-core';

import { replyWithError } from './ErrorReply.js';
import { toExecutionDetailRow, toExecutionRow, toFlowRow } from './ExecutionDisplay.js';
import { type NoticeFields, replyNotFoundOrError } from './NotFoundNotice.js';
import { requireProjectId } from './ProjectIdQuery.js';
import { renderStepsIoText } from './StepIoText.js';

/** `GET /executions`. */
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

/** `GET /flows`. */
export interface FlowListResponse {
	flows: ReturnType<typeof toFlowRow>[];
	total: number;
	caption: string;
}

/** `GET /executions/:id`: the run, or the not-found notice. */
export type ExecutionDetailResponse = Partial<ReturnType<typeof toExecutionDetailRow>> &
	NoticeFields & {
		found: boolean;
		/** Recorded inputs and outputs of the steps, as text. */
		ioText?: string;
	};

export const MAX_EXECUTIONS_LIMIT = 500;
export const MAX_TAIL_CHARS = 1_000_000;

// Typed against ExecutionStatus so a status added to flow-core fails the build here instead of being refused at runtime.
// "recovered" and "paused" are not statuses: they filter the completed runs that saw an error and the runs carrying
// `paused` (stored as running), see filterExecutions.
const EXECUTION_STATUSES = [
	'queued',
	'running',
	'completed',
	'failed',
	're-queued',
] as const satisfies readonly ExecutionStatus[];
const ACCEPTED_STATUS_FILTERS: readonly string[] = [...EXECUTION_STATUSES, PAUSED_STATUS, RECOVERED_STATUS];

function readStatus(query: QueryParams): string | undefined {
	const status = optionalString(query, 'status');
	if (status !== undefined && !ACCEPTED_STATUS_FILTERS.includes(status)) {
		throw new InvalidQueryError(`'status' must be one of ${ACCEPTED_STATUS_FILTERS.join(', ')}, got '${status}'.`);
	}
	return status;
}

/**
 * What the executions table says when it has no row. The three causes need three words: a page past the end (entries
 * exist, `total` says so), a filter that matches nothing, and an install where nothing ever ran.
 */
function emptyMessageOf(total: number, filtered: boolean): string {
	if (total > 0) {
		return 'No executions on this page';
	}
	return filtered ? 'No execution matches the filters' : 'No execution yet: run a flow and it shows here';
}

interface ExecutionFilters {
	status?: string;
	flow?: string;
	flowContains?: string;
	id?: string;
	projectId?: string;
}

/**
 * "110 failed executions", "3 executions with a flow name containing \"deploy\"": the total behind the table (every page,
 * the active filters), so the number of a dashboard tile can be compared with the list it links to.
 */
function countLabelOf(total: number, filters: ExecutionFilters): string {
	const noun = total === 1 ? 'execution' : 'executions';
	const parts = [`${total} ${filters.status === undefined ? '' : `${filters.status} `}${noun}`];
	if (filters.flow !== undefined) {
		parts.push(`of the flow "${filters.flow}"`);
	}
	if (filters.flowContains !== undefined) {
		parts.push(`with a flow name containing "${filters.flowContains}"`);
	}
	if (filters.projectId !== undefined) {
		parts.push(`of the project ${filters.projectId}`);
	}
	if (filters.id !== undefined) {
		parts.push(`with an id starting "${filters.id}"`);
	}
	return parts.join(' ');
}

/** What the flows table says about itself: it is the only place the DSL can show that the list was cut. */
function flowsCaption(shown: number, total: number): string {
	if (total === 0) {
		return 'No flow has run yet';
	}
	if (shown < total) {
		return `${shown} most recent of ${total} flows. Click one to see only its executions, or open ?flow=<flowId>.`;
	}
	return `${total} ${total === 1 ? 'flow' : 'flows'}, most recent first. Click one to see only its executions.`;
}

/**
 * `GET /executions` (history), `GET /executions/:id` (detail) and `GET /flows` (distinct flows, to filter the history by):
 * `flow history` and `flow show`. The free text of a run (errors, step output, relaunch feedback) is served through
 * `stripForServing` (ANSI stripped, nothing else: no secret guessing; masking happens when the daemon writes).
 */
export function registerExecutionRoutes(ctx: ModuleContext, service: FlowQueryService): void {
	/**
	 * `GET /executions/count/running`: the figure next to the Executions menu entry. Same reader as the list; limit 0
	 * keeps the items out of the answer, `total` is the count before pagination.
	 */
	ctx.registerRoute('GET', '/executions/count/running', (_req, reply) => {
		try {
			const { total } = service.listExecutions({ status: 'running', limit: 0 });
			return reply.code(200).send({ count: total });
		} catch (err) {
			return replyWithError(reply, err);
		}
	});

	ctx.registerRoute('GET', '/executions', (req, reply) => {
		const query = (req as { query?: QueryParams }).query ?? {};
		try {
			const limit = optionalInteger(query, 'limit', { min: 1, max: MAX_EXECUTIONS_LIMIT });
			const offset = readPageOffset(query, limit ?? DEFAULT_HISTORY_LIMIT);
			const status = readStatus(query);
			const flow = optionalString(query, 'flow');
			const flowContains = optionalString(query, 'flowContains');
			const id = optionalString(query, 'id');
			const rawProjectId = optionalString(query, 'projectId');
			const projectId = rawProjectId === undefined ? undefined : requireProjectId(rawProjectId);
			const page = service.listExecutions({ limit, offset, status, flow, flowContains, id, projectId });
			const body: ExecutionListResponse = {
				items: page.items.map(record =>
					toExecutionRow(toExecutionSummary(stripErrorsForServing(record), service.projectLookup))
				),
				total: page.total,
				// Execution files that could not be read: the list is incomplete by this many, so a client can say so.
				skipped: page.skipped.length,
				limit: limit ?? DEFAULT_HISTORY_LIMIT,
				offset: offset ?? 0,
				emptyMessage: emptyMessageOf(
					page.total,
					[status, flow, flowContains, id, projectId].some(value => value !== undefined)
				),
				countLabel: countLabelOf(page.total, { status, flow, flowContains, id, projectId }),
			};
			return reply.code(200).send(body);
		} catch (err) {
			return replyWithError(reply, err);
		}
	});

	ctx.registerRoute('GET', '/flows', (req, reply) => {
		const query = (req as { query?: QueryParams }).query ?? {};
		try {
			const limit = optionalInteger(query, 'limit', { min: 1, max: MAX_EXECUTIONS_LIMIT });
			const all = service.listFlows();
			const shown = limit === undefined ? all : all.slice(0, limit);
			const body: FlowListResponse = {
				flows: shown.map(toFlowRow),
				total: all.length,
				caption: flowsCaption(shown.length, all.length),
			};
			return reply.code(200).send(body);
		} catch (err) {
			return replyWithError(reply, err);
		}
	});

	ctx.registerRoute('GET', '/executions/:id', (req, reply) => {
		const { id } = req.params as { id: string };
		const query = (req as { query?: QueryParams }).query ?? {};
		try {
			const tail = optionalInteger(query, 'tail', { min: 1, max: MAX_TAIL_CHARS }) ?? DEFAULT_TAIL_CHARS;
			const full = optionalBoolean(query, 'full', false);
			const resolved = service.getExecution(id);
			// Served before it is rendered: the tail of a step output is cut from the served text, never from the raw one.
			const served = { ...resolved, record: stripRecordForServing(resolved.record) };
			const detail = toExecutionDetail(
				served,
				renderExecutionDetail(served, {
					tail,
					full,
					...(service.projectLookup ? { projectLookup: service.projectLookup } : {}),
				}),
				service.projectLookup
			);
			// The recorded inputs and outputs come from the served record, in their own field: the step rows stay light.
			const body: ExecutionDetailResponse = {
				found: true,
				...toExecutionDetailRow(
					detail,
					readRecordedRetryPolicies(served.record, definitionsDirOf(service.directories.configDir))
				),
				ioText: renderStepsIoText(served.record),
			};
			return reply.code(200).send(body);
		} catch (err) {
			return replyNotFoundOrError(reply, err, id);
		}
	});
}
