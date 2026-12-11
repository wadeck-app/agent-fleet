/**
 * @fork
 * @upstream none
 * @lacks a chart column stacking a bar area over a truncated caption, with a tooltip on the whole column; the dsl-ui Chart does not keep a column for an empty category
 * @considered Chart, Tooltip, Text, Progress
 */
import type { ReactNode } from 'react';

import { Tooltip } from '@wadeck-app/dsl-ui';

export interface RunBarsDayColumnProps {
	title: string;
	label: string;
	/** The bars (or the baseline) of the day. */
	children: ReactNode;
}

/** One day: the bars area over the weekday label. */
export function RunBarsDayColumn({ title, label, children }: RunBarsDayColumnProps) {
	return (
		<Tooltip content={title} className="min-h-0 min-w-0">
			<div data-testid="run-bars-day" className="flex min-h-0 w-full min-w-0 flex-col gap-0.5">
				<div className="relative flex min-h-0 flex-1 items-end justify-center gap-0.5 px-0.5">{children}</div>
				<span className="truncate text-center text-[11px] leading-3 text-muted">{label}</span>
			</div>
		</Tooltip>
	);
}
