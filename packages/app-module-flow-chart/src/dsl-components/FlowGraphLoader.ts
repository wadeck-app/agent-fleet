import { useCallback, useRef } from 'react';

import { type QueryRunner, useQuery } from '@wadeck-app/dsl-renderer';
import type { FlowGraphResult } from 'flow-core';

import { REFRESH_INTERVAL_MS, isGraphResult, isLiveRun } from './FlowGraphLiveness.js';

/** What to draw: one run (with step states) or a flow definition alone. */
export type GraphTarget = { executionId: string } | { flowId: string };

export type GraphState =
	| { state: 'loading' }
	| { state: 'error'; message: string }
	// The record does not exist (the API answers 404): a state of its own, not a failure.
	| { state: 'not-found'; message: string }
	| { state: 'ready'; result: FlowGraphResult; refreshError: string | undefined };

/** The `$queries` entry the views declare (`readGraph`): the answer is a graph, whatever the shell sends back. */
const NOT_A_GRAPH =
	'The answer of the readGraph query is not a flow graph (no graph.nodes / graph.edges). Is the flow-chart module up to date?';

/**
 * Reads the graph through the `readGraph` query of the page and, for a run that is still going, reads it again every
 * few seconds. A failed read keeps the last graph on screen and reports its message next to it.
 */
export function useFlowGraph(readGraph: QueryRunner | undefined, target: GraphTarget): GraphState {
	// The query hook only hands back the message of a failure: the 404 (the API's "this record is not there") is noted here.
	const notFound = useRef(false);
	// Whether the last good answer was a run still going: a failed read of a live run is tried again.
	const shownLive = useRef(false);

	const read = useCallback<QueryRunner>(
		async payload => {
			try {
				const answer = await readGraph!(payload);
				if (!isGraphResult(answer)) {
					throw new Error(NOT_A_GRAPH);
				}
				notFound.current = false;
				return answer;
			} catch (err) {
				notFound.current = (err as { status?: unknown }).status === 404;
				throw err;
			}
		},
		[readGraph]
	);

	const query = useQuery<FlowGraphResult>(readGraph === undefined ? undefined : read, target, {
		paceMs: data => {
			if (data !== undefined) {
				shownLive.current = isLiveRun(data);
			}
			// The daemon may just be busy: a live run is tried again after a failure, a finished one is not.
			return shownLive.current ? REFRESH_INTERVAL_MS : null;
		},
	});

	if (query.data !== undefined) {
		return { state: 'ready', result: query.data, refreshError: query.error };
	}
	if (query.error !== undefined) {
		return { state: notFound.current ? 'not-found' : 'error', message: query.error };
	}
	return { state: 'loading' };
}
