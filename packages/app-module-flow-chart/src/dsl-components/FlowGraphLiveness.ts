import type { FlowGraphResult } from 'flow-core';

/** A run still going is redrawn at this pace, so its steps turn green as they finish. */
export const REFRESH_INTERVAL_MS = 4000;
const LIVE_STATUSES = new Set(['running', 'queued', 're-queued']);

export function isGraphResult(value: unknown): value is FlowGraphResult {
	if (value === null || typeof value !== 'object') {
		return false;
	}
	const graph = (value as { graph?: unknown }).graph as { nodes?: unknown; edges?: unknown } | undefined;
	return graph !== undefined && graph !== null && Array.isArray(graph.nodes) && Array.isArray(graph.edges);
}

/** Whether the run of this answer is still going (a flow definition alone has no run). */
export function isLiveRun(result: FlowGraphResult): boolean {
	return result.execution !== undefined && LIVE_STATUSES.has(result.execution.status);
}
