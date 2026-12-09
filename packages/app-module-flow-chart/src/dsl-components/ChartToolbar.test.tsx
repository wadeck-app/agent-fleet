// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { ReactFlowProvider } from '@xyflow/react';
import { describe, expect, it, vi } from 'vitest';

import { ChartToolbar } from './ChartToolbar.js';

function renderToolbar() {
	return render(
		<ReactFlowProvider>
			<ChartToolbar hint="hint" direction="LR" onToggleDirection={vi.fn()} onFit={vi.fn()} />
		</ReactFlowProvider>
	);
}

describe('ChartToolbar', () => {
	// dsl-ui >= 2026.12.9-487 reads a string icon as an icon NAME: "+" and "-" became the external-link icon in the app.
	it('shows the text glyphs + and - on the zoom buttons, not a dsl-ui icon', () => {
		renderToolbar();
		const zoomIn = screen.getByRole('button', { name: 'Zoom in' });
		const zoomOut = screen.getByRole('button', { name: 'Zoom out' });
		expect(zoomIn.textContent).toBe('+');
		expect(zoomOut.textContent).toBe('-');
		expect(zoomIn.querySelector('svg')).toBeNull();
		expect(zoomOut.querySelector('svg')).toBeNull();
	});

	it('names the toolbar and offers the layout switch of the current direction', () => {
		renderToolbar();
		expect(screen.getByRole('toolbar', { name: 'Chart controls' })).toBeTruthy();
		expect(screen.getByRole('button', { name: 'Switch to vertical layout' })).toBeTruthy();
	});
});
