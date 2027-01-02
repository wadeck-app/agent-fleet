import { FlowCoreError, InvalidQueryError } from '../errors.js';
import type { ExecutionState } from '../execution/ExecutionState.js';
import type { ProjectIdentity } from '../project/ProjectIdentity.js';
import { isPaused } from '../view/PausedText.js';

export interface ExecutionFilterOptions {
	/** Max page size (default 20). Ignored when `id` is set. */
	limit?: number;
	/** Rows skipped before the page (default 0). Ignored when `id` is set. */
	offset?: number;
	/** An execution status, "paused" (see PAUSED_STATUS), or "recovered" (a completed run that saw an error: its status is "completed" and it has a lastError). */
	status?: string;
	/** Exact flow id. */
	flow?: string;
	/** Case-insensitive substring of the flow id: the flow search box of a UI. Combines with `flow`. */
	flowContains?: string;
	/** Execution id prefix. A lookup, not a page: pagination is not applied. */
	id?: string;
	/** Registry id of the project, current or former; records written before project ids existed never match. */
	projectId?: string;
}

export interface FilteredExecutions {
	items: ExecutionState[];
	/** Matches before pagination. */
	total: number;
}

export const DEFAULT_HISTORY_LIMIT = 20;

/** The status filter value for runs that completed after an error (same rule as ExecutionSummary.lastErrorRecovered). */
export const RECOVERED_STATUS = 'recovered';

/**
 * The status filter value for paused runs. Not a status either: a paused run is stored as `running` (or `queued`) plus
 * `paused`, and `status=running` still lists it (the dashboard number of running runs counts it).
 */
export const PAUSED_STATUS = 'paused';

function assertNonNegativeInteger(name: string, value: number): void {
	if (!Number.isInteger(value) || value < 0) {
		throw new InvalidQueryError(`Invalid ${name} '${String(value)}': expected a non-negative integer.`);
	}
}

/**
 * The one place that decides which executions a history query returns, for the table and the
 * JSON output alike. `execs` must already be in display order (see loadExecutions).
 *
 * @param identity required with `opts.projectId`: a record may hold a former id of the project.
 */
export function filterExecutions(
	execs: ExecutionState[],
	opts: ExecutionFilterOptions,
	identity?: ProjectIdentity
): FilteredExecutions {
	const limit = opts.limit ?? DEFAULT_HISTORY_LIMIT;
	const offset = opts.offset ?? 0;
	assertNonNegativeInteger('limit', limit);
	assertNonNegativeInteger('offset', offset);

	let filtered = execs;
	if (opts.status === RECOVERED_STATUS) {
		filtered = filtered.filter(e => e.status === 'completed' && e.lastError !== undefined);
	} else if (opts.status === PAUSED_STATUS) {
		filtered = filtered.filter(e => isPaused(e));
	} else if (opts.status) {
		filtered = filtered.filter(e => e.status === opts.status);
	}
	if (opts.flow) {
		filtered = filtered.filter(e => e.flowId === opts.flow);
	}
	if (opts.projectId) {
		if (identity === undefined) {
			throw new FlowCoreError(
				'Filtering executions by project needs a ProjectIdentity: pass `projectIdentity` to FlowQueryService (or to filterExecutions).',
				'not-configured'
			);
		}
		const ids = identity.idsOf(opts.projectId);
		filtered = filtered.filter(e => e.projectId !== undefined && ids.has(e.projectId));
	}
	if (opts.flowContains) {
		const needle = opts.flowContains.toLowerCase();
		filtered = filtered.filter(e => e.flowId.toLowerCase().includes(needle));
	}
	if (opts.id) {
		// Prefix matching: "6u84" matches "6u84r8gf" -- lenient like task ID resolution
		const prefix = opts.id;
		filtered = filtered.filter(e => e.executionId.startsWith(prefix));
		return { items: filtered, total: filtered.length };
	}
	return { items: filtered.slice(offset, offset + limit), total: filtered.length };
}
