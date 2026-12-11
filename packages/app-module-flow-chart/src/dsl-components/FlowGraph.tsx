import { ButtonLink } from '@wadeck-app/dsl-ui';
import { FLOW_ACTION_BUTTON_STYLE } from 'flow-core/graph-tree';

import { type FetchFunction, type GraphTarget, useFlowGraph } from './FlowGraphLoader.js';
import type { FlowGraphProps } from './FlowGraphProps.js';
import { FlowGraphView } from './FlowGraphView.js';
import { ChartStateNotice } from './forks/ChartStateNotice.js';
import { MissingTargetNotice } from './forks/MissingTargetNotice.js';

/** The executions list of the flow module (its manifest path). */
const EXECUTIONS_PATH = '/modules/flow/executions';

interface FlowGraphByTargetProps {
	target: GraphTarget;
	fetchFunction?: FetchFunction;
}

function targetOf({ executionId, flowId }: FlowGraphProps): GraphTarget | undefined {
	if (typeof executionId === 'string' && executionId !== '') {
		return { executionId };
	}
	if (typeof flowId === 'string' && flowId !== '') {
		return { flowId };
	}
	return undefined;
}

/**
 * The YAML-facing chart: the props are the YAML keys. Turns the ids into a target (a missing id is shown, not hidden)
 * and draws the graph of a run or of a flow definition.
 *
 * @registryCategory composite
 */
export function FlowGraph({ executionId, flowId }: FlowGraphProps) {
	const target = targetOf({ executionId, flowId });
	if (target === undefined) {
		return (
			<MissingTargetNotice>
				{
					'flow-chart:FlowGraph needs executionId or flowId (for example executionId: $route.id), and none resolved to a value.'
				}
			</MissingTargetNotice>
		);
	}
	// A new target is a new chart: the key resets the selection and the loader.
	return <FlowGraphByTarget key={JSON.stringify(target)} target={target} />;
}

/** Loads the graph of a target and draws it. Loading and failures say what happened and what to do. */
export function FlowGraphByTarget({ target, fetchFunction }: FlowGraphByTargetProps) {
	const graph = useFlowGraph(target, fetchFunction);

	if (graph.state === 'loading') {
		return <ChartStateNotice kind="loading" />;
	}
	if (graph.state === 'not-found') {
		return (
			<ChartStateNotice kind="not-found" message={graph.message}>
				<ButtonLink to={EXECUTIONS_PATH} label="See all executions" {...FLOW_ACTION_BUTTON_STYLE} />
			</ChartStateNotice>
		);
	}
	if (graph.state === 'error') {
		return <ChartStateNotice kind="error" message={graph.message} />;
	}
	return <FlowGraphView result={graph.result} refreshError={graph.refreshError} />;
}
