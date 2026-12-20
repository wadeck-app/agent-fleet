import type { QueryRunner } from '@wadeck-app/dsl-renderer';

/**
 * The YAML keys of `flow-chart:FlowGraph`: one of the two ids, usually an expression such as `$route.id`, and the
 * `$queries` entry that reads the graph (`readGraph: $ctx.readGraph`).
 */
export interface FlowGraphProps {
	executionId?: string;
	flowId?: string;
	readGraph?: QueryRunner;
}
