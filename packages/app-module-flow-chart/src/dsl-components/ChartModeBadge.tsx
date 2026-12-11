import { Badge } from '@wadeck-app/dsl-ui';
import type { FlowGraphResult } from 'flow-core';
import { PAUSED_LABEL, WAITING_FOR_WORKSPACE_LABEL } from 'flow-core/graph-tree';

type BadgeVariant = NonNullable<Parameters<typeof Badge>[0]['variant']>;

const EXECUTION_BADGES: Record<string, BadgeVariant> = {
	completed: 'success',
	failed: 'danger',
	running: 'primary',
	queued: 'default',
	're-queued': 'default',
};

function executionBadge(status: string): BadgeVariant {
	const variant = EXECUTION_BADGES[status];
	if (variant === undefined) {
		throw new Error(`Unknown execution status '${status}': add it to EXECUTION_BADGES in ChartModeBadge.tsx.`);
	}
	return variant;
}

/** The status of the run drawn: its status, or paused / waiting for a workspace, which take over. */
export function ChartModeBadge({ execution }: { execution: NonNullable<FlowGraphResult['execution']> }) {
	return (
		<Badge
			label={
				execution.paused
					? PAUSED_LABEL
					: execution.workspaceWait
						? WAITING_FOR_WORKSPACE_LABEL
						: execution.status
			}
			variant={execution.paused || execution.workspaceWait ? 'warning' : executionBadge(execution.status)}
		/>
	);
}
