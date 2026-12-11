import type { CSSProperties, ReactNode } from 'react';

import { ResizeHandle } from '@wadeck-app/dsl-ui';

/**
 * @fork
 * @upstream DockablePanelLayout
 * @lacks the placement of a side panel next to a canvas: floating over it (a slot as tall as the canvas that lets the pointer through around the panel) or docked beside it with a resize handle and boxed by the canvas height; SplitPane has no overlay mode nor that boxing
 * @considered SplitLayout, Drawer, VerticalStack, HorizontalStack
 */
// Written out in full: Tailwind finds classes by scanning source text.
// Floating: the slot is as tall as the chart (inset-y), the panel inside never passes it; the empty part of the slot lets the chart through.
const FLOATING_SLOT_CLASS =
	'mt-3 lg:pointer-events-none lg:absolute lg:inset-y-2 lg:right-2 lg:mt-0 lg:flex lg:w-80 lg:flex-col';
// Drawer: a column of the row, as tall as the chart because the panel is absolutely placed in it and adds no height.
const DRAWER_SLOT_CLASS = 'relative lg:w-[var(--step-drawer-width)] lg:shrink-0';
const DRAWER_FILL_CLASS = 'lg:absolute lg:inset-0 lg:pl-2';

export interface DrawerSettings {
	width: number;
	min: number;
	max: number;
	defaultWidth: number;
	onResize: (width: number) => void;
}

/** Docked right of the canvas when `drawer` is given, floating over it otherwise. */
export function StepPanelDockLayout({
	canvas,
	panel,
	drawer,
}: {
	canvas: ReactNode;
	panel: ReactNode | undefined;
	drawer: DrawerSettings | undefined;
}) {
	if (drawer !== undefined) {
		const slotStyle = { '--step-drawer-width': `${drawer.width}px` } as CSSProperties;
		return (
			<div data-testid="panel-dock" data-mode="docked" className="flex flex-col gap-3 lg:flex-row lg:gap-0">
				<div className="min-w-0 flex-1">{canvas}</div>
				{panel !== undefined && (
					<div
						data-testid="panel-slot"
						data-mode="docked"
						data-width={drawer.width}
						className={DRAWER_SLOT_CLASS}
						style={slotStyle}
					>
						<ResizeHandle
							value={drawer.width}
							min={drawer.min}
							max={drawer.max}
							edge="left"
							defaultValue={drawer.defaultWidth}
							label="Resize the step panel"
							// Hidden below lg, where the panel is not a drawer.
							className="hidden lg:block"
							onChange={drawer.onResize}
						/>
						<div data-testid="panel-fill" className={DRAWER_FILL_CLASS}>
							{panel}
						</div>
					</div>
				)}
			</div>
		);
	}
	return (
		<div data-testid="panel-dock" data-mode="floating" className="relative">
			{canvas}
			{panel !== undefined && (
				<div data-testid="panel-slot" data-mode="floating" className={FLOATING_SLOT_CLASS}>
					{panel}
				</div>
			)}
		</div>
	);
}
