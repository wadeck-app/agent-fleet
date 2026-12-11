import { resolveExpressionValue } from '@wadeck-app/dsl-renderer';

/** The keys a contribution of `flow-chart:FlowChartLink` may carry: nothing that styles the button. */
export const FLOW_CHART_LINK_KEYS = ['target', 'executionId', 'flowId'] as const;

/** The YAML keys of `flow-chart:FlowChartLink`. */
export interface FlowChartLinkProps {
	target: unknown;
	executionId: unknown;
	flowId: unknown;
}

/**
 * Reads the node of a contribution: the declared values resolved against the context, and the keys of the node outside
 * the contract (the platform checks only the root $type, never the props).
 */
export function readFlowChartLinkProps(
	node: Record<string, unknown>,
	ctx: Record<string, unknown>
): { props: FlowChartLinkProps; unexpectedKeys: string[] } {
	const declared: readonly string[] = FLOW_CHART_LINK_KEYS;
	return {
		props: {
			target: resolveExpressionValue(node['target'], ctx),
			executionId: resolveExpressionValue(node['executionId'], ctx),
			flowId: resolveExpressionValue(node['flowId'], ctx),
		},
		// "$type", "$if" and the like belong to the engine, not to the contribution.
		unexpectedKeys: Object.keys(node)
			.filter(key => !key.startsWith('$') && !declared.includes(key))
			.sort(),
	};
}
