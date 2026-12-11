import type { KeyboardEventHandler, ReactNode, Ref } from 'react';

import { ButtonAction } from '@wadeck-app/dsl-ui';

import type { StepPanelDensity, StepPanelLayout } from '../StepPanelExperiment.js';
import { type NodeLookKey, nodeLook } from './NodeLook.js';
import { DENSITY_CLASSES } from './PanelDensity.js';

/**
 * @fork
 * @upstream none
 * @lacks the frame of a step panel: a focusable aside that never grows past the chart, a header with name, id, status badge and a close button, then the body; Card and Drawer do not clip to a caller-sized frame nor stick under the shell bar
 * @considered Card, Drawer, Section, Badge
 */
const BADGE_BASE_CLASS = 'inline-flex w-fit items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium';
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
	label,
	subtitle,
	badge,
	onClose,
	children,
}: {
	panelRef: Ref<HTMLElement>;
	layout: StepPanelLayout;
	density: StepPanelDensity;
	onKeyDown: KeyboardEventHandler;
	/** Name of the step. */
	label: string;
	/** Id of the step, shown under the name when it differs from it. */
	subtitle: string | undefined;
	/** `look` is the status look (see NodeAppearance.ts, NodeLook.ts). */
	badge: { glyph: string; label: string; look: NodeLookKey };
	onClose: () => void;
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
			className={`${PANEL_CLASS} ${classes.text} ${fitClass}`}
		>
			<div
				data-testid="panel-header"
				className={`flex shrink-0 items-start justify-between gap-2 border-b border-border ${classes.padding}`}
			>
				<div className="flex min-w-0 flex-col gap-1">
					<div className="break-words text-base font-semibold">{label}</div>
					{subtitle !== undefined && <div className="break-all font-mono text-xs text-muted">{subtitle}</div>}
					<div className={`${BADGE_BASE_CLASS} ${nodeLook(badge.look).nodeClass}`}>
						<span aria-hidden="true">{badge.glyph}</span> {badge.label}
					</div>
				</div>
				<ButtonAction label="Close" variant="secondary" size="sm" onClick={onClose} />
			</div>
			{children}
		</aside>
	);
}
