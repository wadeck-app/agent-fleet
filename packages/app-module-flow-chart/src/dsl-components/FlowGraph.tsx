import { Notice } from '@wadeck-app/dsl-ui';

import { FlowGraphByTarget } from './FlowGraphByTarget.js';
import type { GraphTarget } from './FlowGraphLoader.js';
import type { FlowGraphProps } from './FlowGraphProps.js';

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
