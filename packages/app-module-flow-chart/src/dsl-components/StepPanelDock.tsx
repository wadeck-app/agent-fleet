import { useState } from 'react';
import type { ReactNode } from 'react';

import type { StepPanelLayout } from '../commons/StepPanelTypes.js';
import { StepPanelDockLayout } from '../dsl-forks/StepPanelDockLayout.js';

export const DRAWER_DEFAULT_WIDTH = 360;
export const DRAWER_MIN_WIDTH = 280;
export const DRAWER_MAX_WIDTH = 640;

/**
 * Where the step panel sits relative to the chart. Wide windows: floating over the chart (`overlay`, `tabs`,
 * `accordion`) or docked right of it (`drawer`, the chart narrows). Narrow windows: below the chart. In every case the
 * panel is boxed by the height of the chart, so it never passes its frame. Nothing is reserved while no step is selected.
 */
export function StepPanelDock({
	layout,
	canvas,
	panel,
}: {
	layout: StepPanelLayout;
	canvas: ReactNode;
	panel: ReactNode | undefined;
}) {
	// Kept here, not in the drawer: closing the panel must not forget the width the reader chose.
	const [drawerWidth, setDrawerWidth] = useState(DRAWER_DEFAULT_WIDTH);
	const drawer =
		layout === 'drawer'
			? {
					width: drawerWidth,
					min: DRAWER_MIN_WIDTH,
					max: DRAWER_MAX_WIDTH,
					defaultWidth: DRAWER_DEFAULT_WIDTH,
					onResize: setDrawerWidth,
				}
			: undefined;
	return <StepPanelDockLayout canvas={canvas} panel={panel} drawer={drawer} />;
}
