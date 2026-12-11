import type { FlowGraphResult } from 'flow-core';

import { WarningBanner } from './forks/WarningBanner.js';

/** The banners above a chart: a failed refresh, a paused run, a wait for a workspace and the warnings of the graph. */
export function ChartNotices({ result, refreshError }: { result: FlowGraphResult; refreshError?: string }) {
	const { graph, execution } = result;
	return (
		<>
			{refreshError !== undefined && (
				<WarningBanner role="alert">
					The chart could not be refreshed: {refreshError} The last known state is shown; it is retried every
					few seconds.
				</WarningBanner>
			)}

			{execution?.paused && (
				<WarningBanner role="status" label="Run paused">
					Paused: no new step starts, the steps already running finish.
					{execution.paused.reason !== undefined && ` Reason: ${execution.paused.reason}.`} Resume with: flow
					unpause {execution.executionId}
				</WarningBanner>
			)}

			{execution?.workspaceWait && (
				<WarningBanner role="status" label="Waiting for a workspace">
					{execution.workspaceWait.message}
				</WarningBanner>
			)}

			{graph.warnings && graph.warnings.length > 0 && (
				<WarningBanner role="status" label="Chart warnings" lines={graph.warnings} />
			)}
		</>
	);
}
