import { describe, expect, it } from 'vitest';

import { REFRESH_INTERVAL_MS, isGraphResult, isLiveRun } from './FlowGraphLiveness.js';
import { BUILD_GRAPH } from './testing/GraphFixtures.js';

describe('isGraphResult', () => {
	it('accepts an answer with graph.nodes and graph.edges', () => {
		expect(isGraphResult({ graph: BUILD_GRAPH })).toBe(true);
	});

	it.each([
		null,
		undefined,
		'x',
		3,
		{},
		{ graph: null },
		{ graph: { nodes: [] } },
		{ graph: { nodes: {}, edges: [] } },
	])('refuses %j', value => {
		expect(isGraphResult(value)).toBe(false);
	});
});

describe('isLiveRun', () => {
	const withStatus = (status: string) =>
		({ graph: BUILD_GRAPH, execution: { executionId: 'e', status, startedAt: '', completedAt: null } }) as never;

	it.each(['running', 'queued', 're-queued'])('%s is live', status => {
		expect(isLiveRun(withStatus(status))).toBe(true);
	});

	it.each(['completed', 'failed'])('%s is not live', status => {
		expect(isLiveRun(withStatus(status))).toBe(false);
	});

	it('a flow definition without a run is not live', () => {
		expect(isLiveRun({ graph: BUILD_GRAPH } as never)).toBe(false);
	});

	it('refreshes every 4 seconds', () => {
		expect(REFRESH_INTERVAL_MS).toBe(4000);
	});
});
