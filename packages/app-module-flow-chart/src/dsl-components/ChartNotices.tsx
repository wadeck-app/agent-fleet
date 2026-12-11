import { Banner, Text, VerticalStack } from '@wadeck-app/dsl-ui';
import type { FlowGraphResult } from 'flow-core';

/** The banners above a chart: a failed refresh, a paused run, a wait for a workspace and the warnings of the graph. */
export function ChartNotices({ result, refreshError }: { result: FlowGraphResult; refreshError?: string }) {
	const { graph, execution } = result;
	return (
		<>
			{refreshError !== undefined && (
				// A warning that interrupts: announced at once, in warning colours.
				<Banner variant="warning" announce="alert">
					The chart could not be refreshed: {refreshError} The last known state is shown; it is retried every
					few seconds.
				</Banner>
			)}

			{execution?.paused && (
				<Banner variant="warning" ariaLabel="Run paused">
					Paused: no new step starts, the steps already running finish.
					{execution.paused.reason !== undefined && ` Reason: ${execution.paused.reason}.`} Resume with: flow
					unpause {execution.executionId}
				</Banner>
			)}

			{execution?.workspaceWait && (
				<Banner variant="warning" ariaLabel="Waiting for a workspace">
					{execution.workspaceWait.message}
				</Banner>
			)}

			{graph.warnings && graph.warnings.length > 0 && (
				<Banner variant="warning" ariaLabel="Chart warnings">
					<VerticalStack gap="gap-1">
						{graph.warnings.map(line => (
							<Text key={line} text={line} />
						))}
					</VerticalStack>
				</Banner>
			)}
		</>
	);
}
