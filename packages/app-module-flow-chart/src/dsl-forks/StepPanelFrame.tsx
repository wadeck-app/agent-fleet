import type { KeyboardEventHandler, ReactNode, Ref } from 'react';

import type { StepPanelDensity, StepPanelLayout } from '../commons/StepPanelTypes.js';
import { DENSITY_CLASSES } from './PanelDensity.js';

/**
 * @fork
 * @upstream FocusablePanel
 * @lacks the frame of a side panel: a focusable aside (tabIndex, onKeyDown for Escape, a ref to focus it) capped by its slot (the chart height) as well as by the window; it sticks under the shell bar (--app-shell-bar-height); Card (dsl-ui 529) sticks (prop sticky) and caps to the viewport (prop maxHeight) but takes no ref, tabIndex nor key handler, cannot be an aside, and cannot be capped by a parent; the stacks take `as`, `elementRef` and data-* but no tabIndex nor key handler
 * @considered Card, Drawer, ScrollArea, SplitLayout
 */
// Written out in full: Tailwind finds classes by scanning source text.
// The sticky shell top bar publishes its height in --app-shell-bar-height (0px outside the shell): the panel sticks and sizes under it.
// A column that clips: the header keeps its height, the body takes the rest and scrolls. The cap is the frame: on a wide window the panel sits in a slot as tall as the chart and is never taller than it nor than the window (the chart can be taller than the window), below the chart on a narrow one (70% of the window).
const PANEL_CLASS =
	'flex min-h-0 flex-col overflow-hidden rounded-lg border border-border bg-surface text-content shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-primary-solid max-h-[70vh] lg:max-h-[min(100%,calc(100vh-var(--app-shell-bar-height,0px)-1rem))]';
// The drawer slot is as tall as the chart: the panel fills it, and follows the window on a chart taller than it.
const DRAWER_FIT_CLASS =
	'lg:sticky lg:top-[calc(var(--app-shell-bar-height,0px)+0.5rem)] lg:h-[min(100%,calc(100vh-var(--app-shell-bar-height,0px)-1rem))]';
// Only the panel catches the pointer where the slot lets the chart through; it follows the window on a chart taller than it.
const FLOATING_FIT_CLASS = 'lg:pointer-events-auto lg:sticky lg:top-[calc(var(--app-shell-bar-height,0px)+0.5rem)]';

export function StepPanelFrame({
	panelRef,
	layout,
	density,
	onKeyDown,
	header,
	children,
}: {
	panelRef: Ref<HTMLElement>;
	layout: StepPanelLayout;
	density: StepPanelDensity;
	onKeyDown: KeyboardEventHandler;
	/** Above the body; it never scrolls with it. */
	header: ReactNode;
	children: ReactNode;
}) {
	const classes = DENSITY_CLASSES[density];
	const fitClass = layout === 'drawer' ? DRAWER_FIT_CLASS : FLOATING_FIT_CLASS;
	return (
		<aside
			ref={panelRef}
			aria-label="Step details"
			tabIndex={-1}
			onKeyDown={onKeyDown}
			data-layout={layout}
			data-density={density}
			className={`${PANEL_CLASS} ${classes.text} ${fitClass}`}
		>
			<div data-testid="panel-header" className={`shrink-0 border-b border-border ${classes.padding}`}>
				{header}
			</div>
			{children}
		</aside>
	);
}
