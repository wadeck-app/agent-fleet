/**
 * @fork
 * @upstream none
 * @lacks a sticky strip under the shell bar that stacks rows of filter chips, with the border and background of the page; FilterBar is not sticky and has no row stacking
 * @considered FilterBar, FilterChips, ChipButton, VerticalStack
 */
import type { ReactNode } from 'react';

const STRIP_CLASS =
	'sticky top-shell-bar z-10 -mx-1 mb-2 flex flex-col gap-1 border-b border-border bg-bg px-1 pb-1.5 pt-1';

/** The sticky container of the chip rows. */
export function StepChipStrip({ children }: { children: ReactNode }) {
	return <div className={STRIP_CLASS}>{children}</div>;
}
