import type { ModuleContext } from '@wadeck-app/app-core-sdk';
import {
	DEFAULT_HISTORY_LIMIT,
	ExecutionLookupError,
	FLOW_CHART_INDEX_PATH,
	FLOW_HEALTHS,
	FLOW_HEALTH_ANY,
	type FlowGraphTarget,
	type FlowHealth,
	type FlowIndexFilter,
	type FlowQueryService,
	type FlowSummary,
	InvalidQueryError,
	type QueryParams,
	chartPathOfExecution,
	chartPathOfFlow,
	countByHealth,
	errorMessage,
	filterFlowSummaries,
	flowHealth,
	optionalInteger,
	optionalString,
	readFlowIndexFilter,
	readPageOffset,
} from 'flow-core';

import { replyWithError } from './ErrorReply.js';

export const MAX_FLOWS_LIMIT = 500;

/**
 * Answer for a run that is not there (stale link, retention cleanup, typo). The lookup error names the data folder, which
 * the page must not show: it goes to the server log, the page gets this text and `notFound: true` (the same wording as
 * the flow module's not-found page).
 */
function replyExecutionNotFound(
	reply: Parameters<typeof replyWithError>[0],
	err: ExecutionLookupError,
	id: string
): void {
	// The lookup error names the data folder, which the page must not show: it stays in the server log.
	console.warn(`[flow-chart] Execution not found: ${errorMessage(err)}`);
	reply.code(404).send({
		error: `Execution ${id} was not found. It may have been removed by the retention cleanup, or the id is wrong.`,
		notFound: true,
	});
}

function readTarget(query: QueryParams): FlowGraphTarget {
	const executionId = optionalString(query, 'executionId');
	const flowId = optionalString(query, 'flowId');
	if (executionId !== undefined && flowId !== undefined) {
		throw new InvalidQueryError(
			"Give only one of 'executionId' (a run, with its step states) or 'flowId' (the definition)."
		);
	}
	if (executionId !== undefined) {
		return { executionId };
	}
	if (flowId !== undefined) {
		return { flowId };
	}
	throw new InvalidQueryError("Give 'executionId' (a run, with its step states) or 'flowId' (the definition alone).");
}

/** One flow of the index: the raw summary plus what the page reads (dates stay ISO: the shell formats them). */
function toIndexRow(flow: FlowSummary) {
	const { lastExecutionId, ...rest } = flow;
	return {
		...rest,
		health: flowHealth(flow),
		// The DSL cannot concatenate an id into a path.
		chartPath: chartPathOfFlow(flow.flowId),
		lastRunChartPath: chartPathOfExecution(lastExecutionId),
	};
}

function capitalized(word: string): string {
	return `${word.charAt(0).toUpperCase()}${word.slice(1)}`;
}

/**
 * What the flows table says when it has no row. The three causes need three words: a page past the end (flows exist,
 * `total` says so), a filter that matches nothing, and an install where nothing ever ran.
 */
function emptyMessageOf(total: number, filtered: boolean): string {
	if (total > 0) {
		return 'No flows on this page';
	}
	return filtered
		? 'No flow matches the filters'
		: 'No flow has run yet: run a flow (flow run <file>) and it shows here';
}

interface HealthChip {
	label: string;
	/** The index page with this health (and the text and page size of the request); never a page: a new filter starts on page 1. */
	to: string;
	/** The active chip is primary, the others secondary: the DSL has no conditional, so the route decides. */
	variant: 'primary' | 'secondary';
}

/** `GET /flows` (below): one page of the flow index. The type of the view source (`response: FlowIndexResponse`). */
export interface FlowIndexResponse {
	flows: ReturnType<typeof toIndexRow>[];
	total: number;
	limit: number;
	offset: number;
	emptyMessage: string;
	chips: Record<typeof FLOW_HEALTH_ANY | FlowHealth, HealthChip>;
}

/**
 * The health toggles of the index, with the number of flows each one would show for the current text filter. The DSL
 * cannot repeat a node, so they are four named objects (`any`, then FLOW_HEALTHS), each rendered by one ButtonLink.
 */
function healthChips(
	flows: Parameters<typeof countByHealth>[0],
	filter: FlowIndexFilter,
	pageSize: number | undefined
): Record<typeof FLOW_HEALTH_ANY | FlowHealth, HealthChip> {
	const counts = countByHealth(flows);
	const chip = (health: typeof FLOW_HEALTH_ANY | FlowHealth, label: string, count: number): HealthChip => {
		const params = new URLSearchParams();
		if (filter.q !== undefined) {
			params.set('q', filter.q);
		}
		if (health !== FLOW_HEALTH_ANY) {
			params.set('health', health);
		}
		if (pageSize !== undefined) {
			params.set('size', String(pageSize));
		}
		const search = params.toString();
		return {
			label: `${label} (${count})`,
			to: search === '' ? FLOW_CHART_INDEX_PATH : `${FLOW_CHART_INDEX_PATH}?${search}`,
			variant: (filter.health ?? FLOW_HEALTH_ANY) === health ? 'primary' : 'secondary',
		};
	};
	return {
		any: chip(FLOW_HEALTH_ANY, capitalized(FLOW_HEALTH_ANY), flows.length),
		...(Object.fromEntries(
			FLOW_HEALTHS.map(health => [health, chip(health, capitalized(health), counts[health])])
		) as Record<FlowHealth, HealthChip>),
	};
}

/**
 * `GET /graph?executionId=` or `?flowId=` (the graph flow-core builds from the flow file, with the step
 * states of the run when there is one), `GET /flows?page&limit&q&health` (a page of the flows that ran, to pick one to
 * draw; q = text in the flow id, health = failing | running | healthy). Read-only.
 */
export function registerGraphRoutes(ctx: ModuleContext, service: FlowQueryService): void {
	ctx.registerRoute('GET', '/graph', (req, reply) => {
		const query = (req as { query?: QueryParams }).query ?? {};
		try {
			const target = readTarget(query);
			const result = service.getFlowGraph(target);
			return reply.code(200).send(result);
		} catch (err) {
			if (err instanceof ExecutionLookupError && (err.kind === 'not-found' || err.kind === 'invalid-id')) {
				const id = optionalString(query, 'executionId') ?? '';
				return replyExecutionNotFound(reply, err, id);
			}
			return replyWithError(reply, err);
		}
	});

	ctx.registerRoute('GET', '/flows', (req, reply) => {
		const query = (req as { query?: QueryParams }).query ?? {};
		try {
			const limit = optionalInteger(query, 'limit', { min: 1, max: MAX_FLOWS_LIMIT }) ?? DEFAULT_HISTORY_LIMIT;
			const offset = readPageOffset(query, limit) ?? 0;
			const filter = readFlowIndexFilter(query);
			const everything = service.listFlows();
			const all = filterFlowSummaries(everything, filter);
			const flows = all.slice(offset, offset + limit).map(toIndexRow);
			const sizeAsked = optionalInteger(query, 'limit', { min: 1, max: MAX_FLOWS_LIMIT });
			const body: FlowIndexResponse = {
				flows,
				total: all.length,
				limit,
				offset,
				emptyMessage: emptyMessageOf(all.length, filter.q !== undefined || filter.health !== undefined),
				// Counts follow the text filter only: a chip says how many flows it would show if clicked.
				chips: healthChips(filterFlowSummaries(everything, { q: filter.q }), filter, sizeAsked),
			};
			return reply.code(200).send(body);
		} catch (err) {
			return replyWithError(reply, err);
		}
	});
}
