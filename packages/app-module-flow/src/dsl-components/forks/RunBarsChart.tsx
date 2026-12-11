/**
 * @fork
 * @upstream none
 * @lacks a bordered box laying N equal columns, one per day, whose element can be measured through a callback ref; the dsl-ui Chart draws nothing for an empty category
 * @considered Chart, Card, Progress, Divider
 */
import type { ReactNode } from 'react';

export interface RunBarsChartProps {
	/** The measuring callback ref of the box (the element may appear after the first render). */
	measureRef: (element: HTMLDivElement | null) => void;
	ariaLabel: string;
	columns: number;
	children: ReactNode;
}

/** The box of the day columns: a labelled group of `columns` equal columns. */
export function RunBarsChart({ measureRef, ariaLabel, columns, children }: RunBarsChartProps) {
	return (
		<div
			ref={measureRef}
			role="group"
			data-columns={columns}
			aria-label={ariaLabel}
			className="grid h-[4.75rem] w-full gap-1 rounded-md border border-border px-2 pb-1 pt-2"
			style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
		>
			{children}
		</div>
	);
}
