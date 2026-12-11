/**
 * @fork
 * @upstream StickyPanel
 * @lacks a block that sticks to the viewport under the sticky app shell bar (its height is published in `--app-shell-bar-height`): either a full-width strip with the page background and a bottom rule, or a narrow side panel that scrolls when taller than 75vh; no dsl-ui layout component sticks
 * @considered SplitLayout, Card, ScrollArea, FilterBar, VerticalStack
 */
import type { ReactNode } from 'react';

const STRIP_CLASS = 'sticky top-shell-bar z-10 -mx-1 mb-2 border-b border-border bg-bg px-1 pb-1.5 pt-1';
const RAIL_CLASS =
	'sticky top-[calc(var(--app-shell-bar-height,0px)+0.5rem)] max-h-[75vh] w-64 shrink-0 self-start overflow-y-auto';

export type StickyBelowShellBarLook = 'strip' | 'rail';

/** `strip`: against the top of the page content; `rail`: 0.5rem under the bar, 16rem wide. */
export function StickyBelowShellBar({ look, children }: { look: StickyBelowShellBarLook; children: ReactNode }) {
	switch (look) {
		case 'strip':
			return <div className={STRIP_CLASS}>{children}</div>;
		case 'rail':
			return <div className={RAIL_CLASS}>{children}</div>;
		default:
			throw new Error(`Unknown sticky look "${String(look)}": expected strip or rail.`);
	}
}
