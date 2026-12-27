import type { QueryRunner } from '@wadeck-app/dsl-renderer';
import { Banner, ButtonLink, Section, Spinner, Text, VerticalStack } from '@wadeck-app/dsl-ui';
import { FLOW_ACTION_BUTTON_STYLE } from 'flow-core/graph-tree';

import { type GraphTarget, useFlowGraph } from './FlowGraphLoader.js';
import { FlowGraphView } from './FlowGraphView.js';

/** The executions list of the flow module (its manifest path). */
const EXECUTIONS_PATH = '/modules/flow/executions';

interface FlowGraphByTargetProps {
	target: GraphTarget;
	readGraph: QueryRunner | undefined;
}

/** Loads the graph of a target and draws it. Loading and failures say what happened and what to do. */
export function FlowGraphByTarget({ target, readGraph }: FlowGraphByTargetProps) {
	const graph = useFlowGraph(readGraph, target);

	if (graph.state === 'loading') {
		return <Spinner label="Loading the flow chart..." />;
	}
	if (graph.state === 'not-found') {
		return (
			<Section title="Execution not found">
				<VerticalStack gap="gap-3">
					<Text text={graph.message} live />
					<ButtonLink to={EXECUTIONS_PATH} label="See all executions" {...FLOW_ACTION_BUTTON_STYLE} />
				</VerticalStack>
			</Section>
		);
	}
	if (graph.state === 'error') {
		return (
			<Banner variant="danger">
				<VerticalStack gap="gap-1">
					<Text text="The flow chart cannot be shown" weight="semibold" />
					<Text text={graph.message} wrap="anywhere" />
				</VerticalStack>
			</Banner>
		);
	}
	return <FlowGraphView result={graph.result} refreshError={graph.refreshError} />;
}
