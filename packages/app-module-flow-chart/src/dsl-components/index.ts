// violations-suppress: ts/no-barrel-index app-core-cli requires src/dsl-components/index.ts as the DSL library entry (default export of the component registry entries); it is not a re-export barrel
import { createElement } from 'react';

import { type ComponentRegistryEntry, type QueryRunner, resolveExpressionValue } from '@wadeck-app/dsl-renderer';
import { Notice } from '@wadeck-app/dsl-ui';

import { FlowChartLink } from './FlowChartLink.js';
import { FLOW_CHART_LINK_KEYS, readFlowChartLinkProps } from './FlowChartLinkProps.js';
import { FlowGraph } from './FlowGraph.js';

function stringOrUndefined(value: unknown): string | undefined {
	return typeof value === 'string' ? value : undefined;
}

function runnerOrUndefined(value: unknown): QueryRunner | undefined {
	return typeof value === 'function' ? (value as QueryRunner) : undefined;
}

// Registered by app-core as `flow-chart:FlowGraph` and `flow-chart:FlowChartLink`.
const entries: ComponentRegistryEntry[] = [
	{
		name: 'FlowGraph',
		category: 'composite',
		tags: ['flow', 'graph', 'chart'],
		knownKeys: ['executionId', 'flowId', 'readGraph'],
		render: ({ node, ctx }) =>
			createElement(FlowGraph, {
				executionId: stringOrUndefined(resolveExpressionValue(node['executionId'], ctx)),
				flowId: stringOrUndefined(resolveExpressionValue(node['flowId'], ctx)),
				readGraph: runnerOrUndefined(resolveExpressionValue(node['readGraph'], ctx)),
			}),
	},
	{
		name: 'FlowChartLink',
		category: 'atomic',
		tags: ['flow', 'chart', 'link'],
		knownKeys: [...FLOW_CHART_LINK_KEYS],
		render: ({ node, ctx }) => {
			const { props, unexpectedKeys } = readFlowChartLinkProps(node, ctx);
			if (unexpectedKeys.length > 0) {
				return createElement(Notice, {
					variant: 'danger',
					maxLines: 6,
					label: `flow-chart:FlowChartLink does not accept ${unexpectedKeys.join(', ')}: its style is fixed by the flow module. Keep only ${FLOW_CHART_LINK_KEYS.join(', ')}.`,
				});
			}
			return createElement(FlowChartLink, props);
		},
	},
];

export default entries;
