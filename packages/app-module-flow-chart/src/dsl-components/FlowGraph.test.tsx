import { MemoryRouter } from 'react-router-dom';

import { render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { FlowGraphByTarget } from './FlowGraphByTarget.js';
import entries from './index.js';
import { BUILD_GRAPH } from './testing/GraphFixtures.js';

const GRAPH_ANSWER = { graph: BUILD_GRAPH, flowId: 'f', flowName: 'Flow F', flowFile: '/f.yml' };

/** The rejection the shell fetcher throws: the API's text as message, the HTTP status next to it. */
function refusal(status: number, message: string): Error {
	return Object.assign(new Error(message), { status });
}

describe('FlowGraph', () => {
	it('shows a loading state, then the chart', async () => {
		const readGraph = vi.fn().mockResolvedValue(GRAPH_ANSWER);
		render(
			<MemoryRouter>
				<FlowGraphByTarget target={{ flowId: 'f' }} readGraph={readGraph} />
			</MemoryRouter>
		);
		expect(screen.getByRole('status', { name: 'Loading the flow chart...' })).toBeInTheDocument();
		await waitFor(() => expect(screen.getByRole('heading', { name: 'f' })).toBeInTheDocument());
		expect(readGraph).toHaveBeenCalledWith({ flowId: 'f' });
	});

	it("shows the API's own message when the chart cannot be built", async () => {
		const readGraph = vi.fn().mockRejectedValue(refusal(500, "Flow file '/x.yml' no longer exists."));
		render(
			<MemoryRouter>
				<FlowGraphByTarget target={{ executionId: 'zzz' }} readGraph={readGraph} />
			</MemoryRouter>
		);
		const alert = await screen.findByRole('alert');
		expect(alert).toHaveTextContent('cannot be shown');
		expect(alert).toHaveTextContent("Flow file '/x.yml' no longer exists.");
	});

	it('shows a not-found state (no red alert) with a link to the executions when the run does not exist', async () => {
		const readGraph = vi.fn().mockRejectedValue(refusal(404, 'Execution zzz was not found.'));
		render(
			<MemoryRouter>
				<FlowGraphByTarget target={{ executionId: 'zzz' }} readGraph={readGraph} />
			</MemoryRouter>
		);
		const notice = await screen.findByRole('region', { name: 'Execution not found' });
		expect(notice).toHaveTextContent('Execution zzz was not found.');
		expect(screen.queryByRole('alert')).toBeNull();
		expect(screen.getByRole('link', { name: 'See all executions' })).toHaveAttribute(
			'href',
			'/modules/flow/executions'
		);
	});
});

describe('registry entries', () => {
	const byName = (name: string) => entries.find(e => e.name === name)!;
	const renderEntry = (name: string, node: Record<string, unknown>, ctx: Record<string, unknown>) =>
		render(<MemoryRouter>{byName(name).render({ node, registry: {}, ctx })}</MemoryRouter>);

	it('registers FlowGraph and FlowChartLink (app-core prefixes them with flow-chart:; FlowChartLink has its own test file)', () => {
		expect(entries.map(e => e.name).sort()).toEqual(['FlowChartLink', 'FlowGraph']);
	});

	it('FlowGraph without any id says what to set', () => {
		renderEntry('FlowGraph', { executionId: '$route.id' }, { $route: {} });
		expect(screen.getByRole('alert')).toHaveTextContent('needs executionId or flowId');
	});

	it('FlowGraph reads the flow chart of $route.flowId through the readGraph query of the page', async () => {
		const readGraph = vi.fn().mockResolvedValue({ ...GRAPH_ANSWER, flowId: 'deploy', flowName: 'Deploy' });
		renderEntry(
			'FlowGraph',
			{ flowId: '$route.flowId', readGraph: '$ctx.readGraph' },
			{ $route: { flowId: 'deploy' }, readGraph }
		);
		await screen.findByRole('heading', { name: 'deploy' });
		expect(readGraph).toHaveBeenCalledWith({ flowId: 'deploy' });
	});

	it('FlowGraph without a readGraph query says which key the view must pass', async () => {
		renderEntry('FlowGraph', { flowId: '$route.flowId' }, { $route: { flowId: 'deploy' } });
		expect(await screen.findByRole('alert')).toHaveTextContent('declare it under `$queries`');
	});
});
