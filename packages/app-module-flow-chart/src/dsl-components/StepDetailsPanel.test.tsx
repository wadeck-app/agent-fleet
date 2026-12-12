import { MemoryRouter } from 'react-router-dom';

import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DEFAULT_DATE_SETTINGS, DateFormatProvider, createDateFormatter } from '@wadeck-app/dsl-ui';
import type { FlowGraphNode } from 'flow-core';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { StepPanelDensity, StepPanelLayout } from '../commons/StepPanelTypes.js';
import { StepDetailsPanel } from './StepDetailsPanel.js';
import { ANNOTATED_RUN_GRAPH, LONG_STDOUT } from './testing/GraphFixtures.js';

function failedStep(): FlowGraphNode {
	const step = ANNOTATED_RUN_GRAPH.nodes.find(node => node.id === 'test');
	if (step === undefined) {
		throw new Error("The fixture has no step 'test'.");
	}
	return step;
}

function okStep(): FlowGraphNode {
	const step = ANNOTATED_RUN_GRAPH.nodes.find(node => node.id === 'plan');
	if (step === undefined) {
		throw new Error("The fixture has no step 'plan'.");
	}
	return step;
}

interface Options {
	layout?: StepPanelLayout;
	density?: StepPanelDensity;
	step?: FlowGraphNode;
	onClose?: () => void;
	onSelectStep?: (id: string) => void;
}

function renderPanel({
	layout = 'overlay',
	density = 'comfortable',
	step = failedStep(),
	onClose,
	onSelectStep,
}: Options = {}) {
	return render(
		<MemoryRouter>
			<StepDetailsPanel
				step={step}
				labelOf={id => id}
				onSelectStep={onSelectStep ?? (() => undefined)}
				onClose={onClose ?? (() => undefined)}
				logsPath="/modules/flow/executions/exec1/logs?step=test"
				layout={layout}
				density={density}
			/>
		</MemoryRouter>
	);
}

afterEach(() => {
	cleanup();
});

describe('StepDetailsPanel frame (baseline)', () => {
	it('is a named landmark that can take the focus, and says which layout and density it wears', () => {
		renderPanel();
		const panel = screen.getByRole('complementary', { name: 'Step details' });
		expect(panel).toHaveAttribute('tabindex', '-1');
		expect(panel).toHaveAttribute('data-layout', 'overlay');
		expect(panel).toHaveAttribute('data-density', 'comfortable');
	});

	it('keeps the header (name, status, Close) outside the scrolling body', () => {
		renderPanel();
		const header = screen.getByTestId('panel-header');
		const body = screen.getByTestId('panel-body');
		expect(within(header).getByText('test')).toBeInTheDocument();
		expect(within(header).getByText(/failed/)).toBeInTheDocument();
		expect(within(header).getByRole('button', { name: 'Close' })).toBeInTheDocument();
		expect(body).not.toContainElement(header);
		expect(body.contains(screen.getByRole('button', { name: 'Close' }))).toBe(false);
	});

	it('scrolls the body inside the panel: a named region the keyboard can reach', () => {
		renderPanel();
		const body = screen.getByRole('region', { name: 'Step details content' });
		expect(body).toBe(screen.getByTestId('panel-body'));
		expect(body).toHaveAttribute('tabindex', '0');
		expect(
			within(screen.getByRole('complementary', { name: 'Step details' })).getByTestId('panel-header')
		).not.toContainElement(body);
	});

	it('shortens a long captured output, in a named scrollable region', () => {
		renderPanel();
		const block = screen.getByRole('region', { name: /^stdout/ });
		expect(block).toHaveAttribute('tabindex', '0');
		expect(block.textContent!.length).toBeLessThan(LONG_STDOUT.length);
	});

	it('shows the error in a named scrollable region too', () => {
		renderPanel();
		const block = screen.getByRole('region', { name: 'Error text' });
		expect(block).toHaveAttribute('tabindex', '0');
		expect(block).toHaveTextContent('exit 1: 3 tests failed');
	});

	it('shows the sections in a reading order: summary, error, inputs, links, outputs', () => {
		renderPanel();
		const regions = ['Error', 'Inputs', 'Data flow', 'Outputs'].map(name => screen.getByRole('region', { name }));
		regions.slice(1).forEach((region, index) => {
			expect(regions[index].compareDocumentPosition(region) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
		});
	});

	it('shows the Cost row once, next to the other run metrics, when the node carries both the meta and the recorded io', () => {
		const step: FlowGraphNode = {
			...okStep(),
			meta: { costUsd: 0.0064, costLabel: '$0.0064' },
			io: {
				declaredInputs: [],
				declaredOutputs: [],
				recorded: { relaunches: [], costLabel: '$0.0064', costUsd: 0.0064, turns: 3 },
				usesOutputOf: [],
				usedBy: [],
				notes: { inputs: '', outputs: '' },
			},
		};
		renderPanel({ step });
		expect(screen.getAllByText('Cost')).toHaveLength(1);
		expect(screen.getAllByText('$0.0064')).toHaveLength(1);
		expect(screen.getByText('Turns')).toBeInTheDocument();
	});
});

describe('StepDetailsPanel dates', () => {
	const dated: FlowGraphNode = {
		...okStep(),
		meta: { startedAt: '2026-08-16T14:05:09.000Z', completedAt: 'soon' },
	};

	// dsl-ui >= 2026.12.9-491 shows the exact instant in its Tooltip card (opened by the pointer resting on the date), no longer in a `title` attribute.
	it('writes Started with the central formatter (long style) and the exact timestamp as tooltip; an unparsable Completed stays as recorded', async () => {
		renderPanel({ step: dated });
		const formatter = createDateFormatter(DEFAULT_DATE_SETTINGS);
		const started = document.querySelector('time[datetime="2026-08-16T14:05:09.000Z"]')!;
		expect(started.textContent).toBe(formatter.format('2026-08-16T14:05:09.000Z', 'long'));
		await userEvent.hover(started);
		expect(
			await screen.findByText(formatter.exact('2026-08-16T14:05:09.000Z'), {}, { timeout: 2000 })
		).toBeInTheDocument();
		expect(screen.getByText('soon')).toBeInTheDocument();
	});

	it('follows the date settings of the user (UTC zone, ISO preset)', async () => {
		const formatter = createDateFormatter({ ...DEFAULT_DATE_SETTINGS, preset: 'iso', timeZone: 'UTC' });
		render(
			<DateFormatProvider formatter={formatter}>
				<MemoryRouter>
					<StepDetailsPanel
						step={dated}
						labelOf={id => id}
						onSelectStep={() => undefined}
						onClose={() => undefined}
						logsPath="/modules/flow/executions/exec1/logs?step=plan"
						layout="overlay"
						density="comfortable"
					/>
				</MemoryRouter>
			</DateFormatProvider>
		);
		const started = document.querySelector('time')!;
		expect(started.textContent).toBe('2026-08-16 14:05:09Z');
		await userEvent.hover(started);
		expect(await screen.findByText('2026-08-16T14:05:09.000Z (UTC)', {}, { timeout: 2000 })).toBeInTheDocument();
	});
});

describe('StepDetailsPanel density', () => {
	// The measures of each density (block height, body padding) are in PanelMeasures.test.ts; the looks are dsl-ui's.
	it.each(['comfortable', 'compact'] as const)('%s reaches the frame of the panel', density => {
		renderPanel({ density });
		expect(screen.getByRole('complementary', { name: 'Step details' })).toHaveAttribute('data-density', density);
		expect(screen.getByRole('region', { name: /^stdout/ })).toBeInTheDocument();
		expect(screen.getByRole('region', { name: 'Error text' })).toBeInTheDocument();
	});
});

describe('StepDetailsPanel keyboard and focus', () => {
	function stubPanelTop(top: number) {
		const scrollIntoView = vi.fn();
		Element.prototype.scrollIntoView = scrollIntoView;
		vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ top } as DOMRect);
		return scrollIntoView;
	}

	it('scrolls the page to the panel when it opens entirely below the visible part (narrow window: under the chart)', () => {
		const scrollIntoView = stubPanelTop(window.innerHeight + 400);
		renderPanel();
		expect(scrollIntoView).toHaveBeenCalledWith({ block: 'nearest' });
	});

	it('does not move the page when the panel opens in view', () => {
		const scrollIntoView = stubPanelTop(100);
		renderPanel();
		expect(scrollIntoView).not.toHaveBeenCalled();
	});

	it('moves the focus to the panel when it opens', () => {
		renderPanel();
		expect(screen.getByRole('complementary', { name: 'Step details' })).toHaveFocus();
	});

	it('moves the focus to the panel again when another step is shown', () => {
		const view = renderPanel();
		screen.getByRole('button', { name: 'Close' }).focus();
		view.rerender(
			<MemoryRouter>
				<StepDetailsPanel
					step={okStep()}
					labelOf={id => id}
					onSelectStep={() => undefined}
					onClose={() => undefined}
					logsPath={undefined}
					layout="overlay"
					density="comfortable"
				/>
			</MemoryRouter>
		);
		expect(screen.getByRole('complementary', { name: 'Step details' })).toHaveFocus();
	});

	it('closes on Escape from anywhere inside the panel', () => {
		const onClose = vi.fn();
		renderPanel({ onClose });
		fireEvent.keyDown(screen.getByRole('button', { name: 'Close' }), { key: 'Escape' });
		expect(onClose).toHaveBeenCalledTimes(1);
	});

	it('labels the close button and the scroll area for assistive technology', () => {
		renderPanel();
		expect(screen.getByRole('button', { name: 'Close' })).toBeInTheDocument();
		expect(screen.getByTestId('panel-body')).toHaveAttribute('tabindex', '0');
		expect(screen.getByTestId('panel-body')).toHaveAttribute('aria-label', 'Step details content');
	});
});

describe('StepDetailsPanel copy', () => {
	function stubClipboard(writeText: (text: string) => Promise<void>) {
		Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
	}

	it('copies the whole captured output of a stream', async () => {
		const writeText = vi.fn().mockResolvedValue(undefined);
		stubClipboard(writeText);
		renderPanel();
		fireEvent.click(screen.getByRole('button', { name: 'Copy stdout' }));
		await waitFor(() => expect(writeText).toHaveBeenCalledWith(LONG_STDOUT));
		expect(await screen.findByRole('button', { name: 'Copied' })).toBeInTheDocument();
	});

	it('copies the error text', async () => {
		const writeText = vi.fn().mockResolvedValue(undefined);
		stubClipboard(writeText);
		renderPanel();
		fireEvent.click(screen.getByRole('button', { name: 'Copy error' }));
		await waitFor(() => expect(writeText).toHaveBeenCalledWith('exit 1: 3 tests failed'));
	});

	it('says why a copy failed instead of failing silently', async () => {
		stubClipboard(() => Promise.reject(new Error('Document is not focused')));
		renderPanel();
		fireEvent.click(screen.getByRole('button', { name: 'Copy error' }));
		expect(await screen.findByRole('alert')).toHaveTextContent(/Copy failed: .*Document is not focused/);
	});
});

describe('StepDetailsPanel layout tabs', () => {
	it('shows one tab per block that has content, the error first for a failed step', () => {
		renderPanel({ layout: 'tabs' });
		const tabs = within(screen.getByRole('tablist', { name: 'Step sections' })).getAllByRole('tab');
		expect(tabs.map(tab => tab.textContent)).toEqual(['Summary', 'Error', 'Inputs', 'Links', 'Outputs']);
		expect(screen.getByRole('tab', { name: 'Error' })).toHaveAttribute('aria-selected', 'true');
	});

	it('opens on Summary for a step without error, and has no Error tab', () => {
		renderPanel({ layout: 'tabs', step: okStep() });
		expect(screen.queryByRole('tab', { name: 'Error' })).toBeNull();
		expect(screen.getByRole('tab', { name: 'Summary' })).toHaveAttribute('aria-selected', 'true');
	});

	it('shows only the selected block', async () => {
		renderPanel({ layout: 'tabs' });
		expect(screen.getByLabelText('Error text')).toBeInTheDocument();
		expect(screen.queryByLabelText(/^stdout/)).toBeNull();
		// Radix selects a tab on the mouse press (button 0), not on the click event.
		fireEvent.mouseDown(screen.getByRole('tab', { name: 'Outputs' }), { button: 0 });
		expect(await screen.findByLabelText(/^stdout/)).toBeInTheDocument();
		expect(screen.queryByLabelText('Error text')).toBeNull();
		expect(screen.getByRole('tabpanel', { name: 'Outputs' })).toBeInTheDocument();
	});

	it('moves between tabs with the arrow keys (roving tabindex)', async () => {
		renderPanel({ layout: 'tabs' });
		const error = screen.getByRole('tab', { name: 'Error' });
		expect(error).toHaveAttribute('tabindex', '0');
		expect(screen.getByRole('tab', { name: 'Inputs' })).toHaveAttribute('tabindex', '-1');
		fireEvent.keyDown(error, { key: 'ArrowRight' });
		await waitFor(() =>
			expect(screen.getByRole('tab', { name: 'Inputs' })).toHaveAttribute('aria-selected', 'true')
		);
		await waitFor(() => expect(screen.getByRole('tab', { name: 'Inputs' })).toHaveFocus());
		fireEvent.keyDown(screen.getByRole('tab', { name: 'Inputs' }), { key: 'End' });
		await waitFor(() =>
			expect(screen.getByRole('tab', { name: 'Outputs' })).toHaveAttribute('aria-selected', 'true')
		);
		fireEvent.keyDown(screen.getByRole('tab', { name: 'Outputs' }), { key: 'ArrowRight' });
		await waitFor(() =>
			expect(screen.getByRole('tab', { name: 'Summary' })).toHaveAttribute('aria-selected', 'true')
		);
	});

	it('keeps all five tabs of a failed step in the strip and reachable by keyboard', async () => {
		renderPanel({ layout: 'tabs' });
		const tabs = within(screen.getByRole('tablist', { name: 'Step sections' })).getAllByRole('tab');
		expect(tabs.map(tab => tab.textContent)).toEqual(['Summary', 'Error', 'Inputs', 'Links', 'Outputs']);
		fireEvent.keyDown(screen.getByRole('tab', { name: 'Error' }), { key: 'Home' });
		await waitFor(() => expect(screen.getByRole('tab', { name: 'Summary' })).toHaveFocus());
		for (const name of ['Error', 'Inputs', 'Links', 'Outputs']) {
			fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'ArrowRight' });
			await waitFor(() => expect(screen.getByRole('tab', { name })).toHaveFocus());
		}
	});

	it('lays out in the frame as tabs', () => {
		renderPanel({ layout: 'tabs' });
		expect(screen.getByRole('complementary', { name: 'Step details' })).toHaveAttribute('data-layout', 'tabs');
		// The tab strip stays outside the scrolling panel; the panel is the focus stop, named by its active tab.
		const panel = screen.getByRole('tabpanel', { name: 'Error' });
		expect(panel).toHaveAttribute('tabindex', '0');
		expect(panel).not.toContainElement(screen.getByRole('tablist'));
		expect(screen.getByTestId('panel-body')).toContainElement(screen.getByRole('tablist'));
		expect(screen.getByTestId('panel-body')).toContainElement(panel);
	});

	it('goes back to the default tab when another step is shown', async () => {
		const view = renderPanel({ layout: 'tabs' });
		// Radix selects a tab on mouse press, not on click.
		fireEvent.mouseDown(screen.getByRole('tab', { name: 'Outputs' }), { button: 0 });
		// Proves the selection really moved before the step changes (a no-op click would make the final check vacuous).
		await waitFor(() =>
			expect(screen.getByRole('tab', { name: 'Outputs' })).toHaveAttribute('aria-selected', 'true')
		);
		view.rerender(
			<MemoryRouter>
				<StepDetailsPanel
					step={okStep()}
					labelOf={id => id}
					onSelectStep={() => undefined}
					onClose={() => undefined}
					logsPath={undefined}
					layout="tabs"
					density="comfortable"
				/>
			</MemoryRouter>
		);
		expect(screen.getByRole('tab', { name: 'Summary' })).toHaveAttribute('aria-selected', 'true');
	});
});

describe('StepDetailsPanel layout accordion', () => {
	it('opens the error and collapses the other sections', () => {
		renderPanel({ layout: 'accordion' });
		expect(screen.getByRole('button', { name: /^Error/ })).toHaveAttribute('aria-expanded', 'true');
		expect(screen.getByRole('button', { name: /^Inputs/ })).toHaveAttribute('aria-expanded', 'false');
		expect(screen.getByRole('button', { name: /^Outputs/ })).toHaveAttribute('aria-expanded', 'false');
		expect(screen.getByRole('button', { name: /^Summary/ })).toHaveAttribute('aria-expanded', 'false');
		expect(screen.getByLabelText('Error text')).toBeInTheDocument();
		expect(screen.queryByLabelText(/^stdout/)).toBeNull();
	});

	it('opens the summary when the step has no error to show', () => {
		renderPanel({ layout: 'accordion', step: okStep() });
		expect(screen.getByRole('button', { name: /^Summary/ })).toHaveAttribute('aria-expanded', 'true');
	});

	it('expands and collapses a section on click', () => {
		renderPanel({ layout: 'accordion' });
		fireEvent.click(screen.getByRole('button', { name: /^Outputs/ }));
		expect(screen.getByRole('button', { name: /^Outputs/ })).toHaveAttribute('aria-expanded', 'true');
		expect(screen.getByLabelText(/^stdout/)).toBeInTheDocument();
		fireEvent.click(screen.getByRole('button', { name: /^Outputs/ }));
		expect(screen.queryByLabelText(/^stdout/)).toBeNull();
	});

	it('scrolls the sections inside the frame: a named region the keyboard can reach', () => {
		renderPanel({ layout: 'accordion' });
		expect(screen.getByRole('complementary', { name: 'Step details' })).toHaveAttribute('data-layout', 'accordion');
		const body = screen.getByRole('region', { name: 'Step details content' });
		expect(body).toHaveAttribute('tabindex', '0');
		expect(body).toBe(screen.getByTestId('panel-body'));
	});
});

describe('StepDetailsPanel layout drawer', () => {
	it('wears the drawer layout and keeps the same scrolling body', () => {
		renderPanel({ layout: 'drawer' });
		expect(screen.getByRole('complementary', { name: 'Step details' })).toHaveAttribute('data-layout', 'drawer');
		expect(screen.getByRole('region', { name: 'Step details content' })).toHaveAttribute('tabindex', '0');
	});
});

describe('StepDetailsPanel links', () => {
	it('selects the linked step', () => {
		const onSelectStep = vi.fn();
		renderPanel({ onSelectStep });
		fireEvent.click(screen.getByRole('button', { name: 'plan' }));
		expect(onSelectStep).toHaveBeenCalledWith('plan');
	});
});
