import { ButtonLink } from '@wadeck-app/dsl-ui';
import { FLOW_ACTION_BUTTON_STYLE } from 'flow-core/graph-tree';

import { type FetchFunction, type GraphTarget, useFlowGraph } from './FlowGraphLoader.js';
import { FlowGraphView } from './FlowGraphView.js';
import { ChartStateNotice } from './forks/ChartStateNotice.js';

/** The executions list of the flow module (its manifest path). */
const EXECUTIONS_PATH = '/modules/flow/executions';

interface FlowGraphProps {
	target: GraphTarget;
	fetchFunction?: FetchFunction;
}

/** Loads the graph of a run or of a flow definition and draws it. Loading and failures say what happened and what to do. */
export function FlowGraph({ target, fetchFunction }: FlowGraphProps) {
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
