/**
 * @fork
 * @upstream none
 * @lacks a chart column stacking a bar area over a truncated caption, with a tooltip on the whole column; the dsl-ui Chart does not keep a column for an empty category
 * @considered Chart, Tooltip, Text, Progress
 */
import type { ReactNode } from 'react';

export interface RunBarsDayColumnProps {
	title: string;
	label: string;
	labelTitle: string;
	/** The bars (or the baseline) of the day. */
	children: ReactNode;
}

/** One day: the bars area over the weekday label. */
export function RunBarsDayColumn({ title, label, labelTitle, children }: RunBarsDayColumnProps) {
	return (
		<div data-testid="run-bars-day" title={title} className="flex min-h-0 min-w-0 flex-col gap-0.5">
			<div className="relative flex min-h-0 flex-1 items-end justify-center gap-0.5 px-0.5">{children}</div>
			<span title={labelTitle} className="truncate text-center text-[11px] leading-3 text-muted">
				{label}
			</span>
		</div>
	);
}
