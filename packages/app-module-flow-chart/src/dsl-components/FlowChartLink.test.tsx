import type { ComponentProps } from 'react';
import { MemoryRouter } from 'react-router-dom';

import { render, screen } from '@testing-library/react';
import { FLOW_ACTION_BUTTON_STYLE, FLOW_CHART_INDEX_PATH } from 'flow-core';
import { describe, expect, it, vi } from 'vitest';

import { FlowChartLink } from './FlowChartLink.js';
import entries from './index.js';

// Spy on the props FlowChartLink gives the dsl-ui ButtonLink: the look is dsl-ui's to test, the style passed is ours.
const buttonLinkProps = vi.hoisted(() => [] as Record<string, unknown>[]);
vi.mock('@wadeck-app/dsl-ui', async importOriginal => {
	const original = await importOriginal<typeof import('@wadeck-app/dsl-ui')>();
	return {
		...original,
		ButtonLink: (props: ComponentProps<typeof original.ButtonLink>) => {
			buttonLinkProps.push({ ...props });
			return original.ButtonLink(props);
		},
	};
});

describe('FlowChartLink', () => {
	it('links to the chart page of the execution', () => {
		render(
			<MemoryRouter>
				<FlowChartLink target="execution" executionId="abc 1" flowId={undefined} />
			</MemoryRouter>
		);
		expect(screen.getByRole('link', { name: 'Flow chart' })).toHaveAttribute(
			'href',
			'/modules/flow-chart/flows/runs/abc%201'
		);
	});

	it('links to the flows index for the index target', () => {
		render(
			<MemoryRouter>
				<FlowChartLink target="index" executionId={undefined} flowId={undefined} />
			</MemoryRouter>
		);
		expect(screen.getByRole('link', { name: 'Flow charts' })).toHaveAttribute('href', FLOW_CHART_INDEX_PATH);
	});

	it('gives the ButtonLink exactly the contract style, whatever the target', () => {
		for (const [target, name] of [
			['execution', 'Flow chart'],
			['index', 'Flow charts'],
			['flow', 'Flow definition'],
		] as const) {
			buttonLinkProps.length = 0;
			const { unmount } = render(
				<MemoryRouter>
					<FlowChartLink target={target} executionId="e1" flowId="deploy" />
				</MemoryRouter>
			);
			expect(screen.getByRole('link', { name }), target).toBeInTheDocument();
			expect(buttonLinkProps, target).toHaveLength(1);
			expect(buttonLinkProps[0], target).toMatchObject(FLOW_ACTION_BUTTON_STYLE);
			unmount();
		}
	});

	it('says what is wrong when no id reaches the execution target, instead of rendering nothing', () => {
		render(<FlowChartLink target="execution" executionId={undefined} flowId={undefined} />);
		expect(screen.getByRole('alert')).toHaveTextContent('executionId: $route.id');
	});

	it('refuses a target it does not know, naming the allowed ones', () => {
		render(<FlowChartLink target="elsewhere" executionId="e1" flowId="f1" />);
		expect(screen.getByRole('alert')).toHaveTextContent('target: execution');
		expect(screen.getByRole('alert')).toHaveTextContent('target: index');
		expect(screen.getByRole('alert')).toHaveTextContent('target: flow');
		expect(screen.queryByRole('link')).toBeNull();
	});
});

describe('FlowChartLink registry entry', () => {
	const entry = entries.find(candidate => candidate.name === 'FlowChartLink')!;
	const renderNode = (node: Record<string, unknown>, ctx: Record<string, unknown> = {}) =>
		render(<MemoryRouter>{entry.render({ node, registry: {}, ctx })}</MemoryRouter>);

	it('declares exactly the keys of its contract', () => {
		expect(entry.knownKeys).toEqual(['target', 'executionId', 'flowId']);
	});

	it('reads executionId from the host page context ($route.id)', () => {
		renderNode(
			{ $type: 'flow-chart:FlowChartLink', target: 'execution', executionId: '$route.id' },
			{ $route: { id: 'exec9' } }
		);
		expect(screen.getByRole('link', { name: 'Flow chart' })).toHaveAttribute(
			'href',
			'/modules/flow-chart/flows/runs/exec9'
		);
	});

	it('reads flowId from a row of the executions table ($ctx.row.flowId)', () => {
		renderNode(
			{ $type: 'flow-chart:FlowChartLink', target: 'flow', flowId: '$ctx.row.flowId' },
			{ row: { flowId: 'deploy it' } }
		);
		expect(screen.getByRole('link', { name: 'Flow definition' })).toHaveAttribute(
			'href',
			'/modules/flow-chart/flows/deploy%20it'
		);
	});

	it('refuses a contribution with several keys outside its contract, naming them sorted and why', () => {
		renderNode({
			$type: 'flow-chart:FlowChartLink',
			target: 'execution',
			executionId: 'e1',
			variant: 'x',
			className: 'y',
		});
		const alert = screen.getByRole('alert');
		expect(alert).toHaveTextContent('className, variant');
		expect(alert).toHaveTextContent('style is fixed');
		expect(screen.queryByRole('link')).toBeNull();
	});

	it.each(['className', 'style', 'variant', 'size', 'label'])(
		'refuses a contribution that passes %s: the style comes only from the contract',
		key => {
			renderNode({ $type: 'flow-chart:FlowChartLink', target: 'index', [key]: 'x' });
			expect(screen.getByRole('alert')).toHaveTextContent(key);
			expect(screen.queryByRole('link')).toBeNull();
		}
	);
});

describe('FlowChartLink flow target', () => {
	it('links to the definition chart of the flow', () => {
		render(
			<MemoryRouter>
				<FlowChartLink target="flow" executionId={undefined} flowId="deploy it" />
			</MemoryRouter>
		);
		expect(screen.getByRole('link', { name: 'Flow definition' })).toHaveAttribute(
			'href',
			'/modules/flow-chart/flows/deploy%20it'
		);
	});

	it('says what is wrong when no flow id reaches the flow target, instead of rendering nothing', () => {
		render(<FlowChartLink target="flow" executionId="e1" flowId={undefined} />);
		expect(screen.getByRole('alert')).toHaveTextContent('flowId');
		expect(screen.queryByRole('link')).toBeNull();
	});
});
