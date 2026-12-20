import type { QueryRunner } from '@wadeck-app/dsl-renderer';
import { Banner, ButtonLink, Notice, Section, Spinner, Text, VerticalStack } from '@wadeck-app/dsl-ui';
import { FLOW_ACTION_BUTTON_STYLE } from 'flow-core/graph-tree';

import { type GraphTarget, useFlowGraph } from './FlowGraphLoader.js';
import type { FlowGraphProps } from './FlowGraphProps.js';
import { FlowGraphView } from './FlowGraphView.js';

/** The executions list of the flow module (its manifest path). */
const EXECUTIONS_PATH = '/modules/flow/executions';

interface FlowGraphByTargetProps {
	target: GraphTarget;
	readGraph: QueryRunner | undefined;
}

function targetOf({ executionId, flowId }: Pick<FlowGraphProps, 'executionId' | 'flowId'>): GraphTarget | undefined {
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
 * and draws the graph of a run or of a flow definition, read through the `readGraph` query of the view.
 *
 * @registryCategory composite
 */
export function FlowGraph({ executionId, flowId, readGraph }: FlowGraphProps) {
	const target = targetOf({ executionId, flowId });
	if (target === undefined) {
		return (
			<Notice
				variant="danger"
				maxLines={6}
				label="flow-chart:FlowGraph needs executionId or flowId (for example executionId: $route.id), and none resolved to a value."
			/>
		);
	}
	// A new target is a new chart: the key resets the selection and the loader.
	return <FlowGraphByTarget key={JSON.stringify(target)} target={target} readGraph={readGraph} />;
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
