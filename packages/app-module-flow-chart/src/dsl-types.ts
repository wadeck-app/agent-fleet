// Response types of the `$type: http` sources of the dsl-views (`response: <TypeName>`, read by `app-core-cli check`).
// Written from the route code (backend/GraphRoutes.ts, `GET /flows`): keep both in step.
import type { FLOW_HEALTH_ANY, FlowHealth, FlowSummary } from 'flow-core';

/** One row of the flows table: a flow summary without its last execution id, plus health and the two chart paths. */
type FlowIndexRow = {
	[K in keyof Omit<FlowSummary, 'lastExecutionId'>]: Omit<FlowSummary, 'lastExecutionId'>[K];
} & {
	health: FlowHealth;
	chartPath: string;
	lastRunChartPath: string;
};

/** A health toggle, rendered by one ButtonLink. */
export interface FlowHealthChip {
	label: string;
	to: string;
	variant: 'primary' | 'secondary';
}

/** `GET /flows` (GraphRoutes.ts): one page of the flow index. */
export interface FlowIndexResponse {
	flows: FlowIndexRow[];
	total: number;
	limit: number;
	offset: number;
	emptyMessage: string;
	chips: Record<typeof FLOW_HEALTH_ANY | FlowHealth, FlowHealthChip>;
}
