import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import type { StepPanelLayout } from '../commons/StepPanelTypes.js';
import { DRAWER_DEFAULT_WIDTH, DRAWER_MAX_WIDTH, DRAWER_MIN_WIDTH, StepPanelDock } from './StepPanelDock.js';

function renderDock(layout: StepPanelLayout, withPanel = true) {
	return render(
		<StepPanelDock
			layout={layout}
			canvas={<div data-testid="canvas">canvas</div>}
			panel={withPanel ? <aside aria-label="Step details">panel</aside> : undefined}
		/>
	);
}

afterEach(() => {
	cleanup();
});

describe('StepPanelDock floating layouts', () => {
	it.each(['overlay', 'tabs', 'accordion'] as const)('%s floats over the canvas, inside the frame', layout => {
		renderDock(layout);
		const slot = screen.getByTestId('panel-slot');
		expect(slot).toHaveAttribute('data-mode', 'floating');
		expect(screen.getByTestId('panel-dock')).toHaveAttribute('data-mode', 'floating');
		expect(screen.getByTestId('panel-dock')).toContainElement(screen.getByTestId('canvas'));
		expect(slot).toContainElement(screen.getByRole('complementary', { name: 'Step details' }));
		expect(screen.queryByRole('separator')).toBeNull();
	});

	it('takes no room and draws no slot while nothing is selected', () => {
		renderDock('overlay', false);
		expect(screen.queryByTestId('panel-slot')).toBeNull();
		expect(screen.getByTestId('canvas')).toBeInTheDocument();
	});
});

describe('StepPanelDock drawer', () => {
	it('docks the panel beside the canvas, over the full canvas height, without adding height', () => {
		renderDock('drawer');
		expect(screen.getByTestId('panel-dock')).toHaveAttribute('data-mode', 'docked');
		const slot = screen.getByTestId('panel-slot');
		expect(slot).toHaveAttribute('data-mode', 'docked');
		// The panel sits in the fill of the slot, not in the flow: its content never stretches the row taller than the canvas.
		expect(within(slot).getByTestId('panel-fill')).toContainElement(
			screen.getByRole('complementary', { name: 'Step details' })
		);
		expect(screen.getByTestId('panel-dock')).toContainElement(screen.getByTestId('canvas'));
		expect(screen.getByTestId('panel-dock')).toContainElement(slot);
	});

	it('starts at the default width, announced on a separator', () => {
		renderDock('drawer');
		const handle = screen.getByRole('separator', { name: 'Resize the step panel' });
		expect(handle).toHaveAttribute('aria-orientation', 'vertical');
		expect(handle).toHaveAttribute('aria-valuenow', String(DRAWER_DEFAULT_WIDTH));
		expect(handle).toHaveAttribute('aria-valuemin', String(DRAWER_MIN_WIDTH));
		expect(handle).toHaveAttribute('aria-valuemax', String(DRAWER_MAX_WIDTH));
		expect(screen.getByTestId('panel-slot')).toHaveAttribute('data-width', String(DRAWER_DEFAULT_WIDTH));
	});

	it('widens with the left arrow, narrows with the right arrow and stays within its bounds', () => {
		renderDock('drawer');
		const handle = screen.getByRole('separator');
		fireEvent.keyDown(handle, { key: 'ArrowLeft' });
		expect(handle).toHaveAttribute('aria-valuenow', String(DRAWER_DEFAULT_WIDTH + 16));
		fireEvent.keyDown(handle, { key: 'ArrowRight' });
		fireEvent.keyDown(handle, { key: 'ArrowRight' });
		expect(handle).toHaveAttribute('aria-valuenow', String(DRAWER_DEFAULT_WIDTH - 16));
		fireEvent.keyDown(handle, { key: 'Home' });
		expect(handle).toHaveAttribute('aria-valuenow', String(DRAWER_MIN_WIDTH));
		fireEvent.keyDown(handle, { key: 'ArrowRight' });
		expect(handle).toHaveAttribute('aria-valuenow', String(DRAWER_MIN_WIDTH));
		fireEvent.keyDown(handle, { key: 'End' });
		expect(handle).toHaveAttribute('aria-valuenow', String(DRAWER_MAX_WIDTH));
		fireEvent.keyDown(handle, { key: 'ArrowLeft' });
		expect(handle).toHaveAttribute('aria-valuenow', String(DRAWER_MAX_WIDTH));
	});

	it('widens when dragged to the left', () => {
		renderDock('drawer');
		const handle = screen.getByRole('separator');
		fireEvent.pointerDown(handle, { clientX: 900, pointerId: 1 });
		fireEvent.pointerMove(handle, { clientX: 840, pointerId: 1 });
		expect(handle).toHaveAttribute('aria-valuenow', String(DRAWER_DEFAULT_WIDTH + 60));
		fireEvent.pointerUp(handle, { clientX: 840, pointerId: 1 });
		fireEvent.pointerMove(handle, { clientX: 700, pointerId: 1 });
		expect(handle).toHaveAttribute('aria-valuenow', String(DRAWER_DEFAULT_WIDTH + 60));
	});

	it('goes back to the default width on a double-click', () => {
		renderDock('drawer');
		const handle = screen.getByRole('separator');
		fireEvent.keyDown(handle, { key: 'End' });
		fireEvent.doubleClick(handle);
		expect(handle).toHaveAttribute('aria-valuenow', String(DRAWER_DEFAULT_WIDTH));
	});

	it('keeps the width chosen while the panel is closed and reopened', () => {
		const view = renderDock('drawer');
		fireEvent.keyDown(screen.getByRole('separator'), { key: 'ArrowLeft' });
		view.rerender(<StepPanelDock layout="drawer" canvas={<div>canvas</div>} panel={undefined} />);
		expect(screen.queryByRole('separator')).toBeNull();
		view.rerender(<StepPanelDock layout="drawer" canvas={<div>canvas</div>} panel={<aside>panel</aside>} />);
		expect(screen.getByRole('separator')).toHaveAttribute('aria-valuenow', String(DRAWER_DEFAULT_WIDTH + 16));
	});
});
