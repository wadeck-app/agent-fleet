/**
 * @fork
 * @upstream BarChart
 * @lacks a bar chart that keeps a column for a day without data (a baseline), makes each bar a link to a page and takes its box measured through a callback ref; the dsl-ui Chart draws nothing for an empty category and its bars are not links (no per-bar href)
 * @considered Chart, Progress, Tooltip, ButtonLink, Divider
 */
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';

import { Tooltip } from '@wadeck-app/dsl-ui';

export type RunBarsTone = 'completed' | 'failed';

const TONE_CLASS: Record<RunBarsTone, string> = {
	completed: 'bg-success',
	failed: 'bg-danger',
};

// The link takes the whole height of its half column, so a short bar is easy to hit; the coloured bar inside dims on hover
// and the link shows a ring on keyboard focus.
const LINK_CLASSES =
	'group flex h-full w-full max-w-4 items-end rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-primary';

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

/** The baseline of a day without run. */
export function RunBarsBaseline() {
	return <div data-testid="run-bars-baseline" className="h-0.5 w-full rounded-full bg-border" />;
}

/** A bar with nothing to open: keeps the column of the other bar, takes no focus. */
export function RunBarsEmptyBar() {
	return <div data-testid="run-bars-bar" data-height={0} className="w-full max-w-4" style={{ height: '0%' }} />;
}

export interface RunBarsBarLinkProps {
	to: string;
	ariaLabel: string;
	title: string;
	/** Height of the coloured bar, in percent of the link. */
	height: number;
	tone: RunBarsTone;
}

/** One bar of a day, a link to the page listing the runs of its status. */
export function RunBarsBarLink({ to, ariaLabel, title, height, tone }: RunBarsBarLinkProps) {
	return (
		<Link to={to} aria-label={ariaLabel} title={title} className={LINK_CLASSES}>
			<span
				data-testid="run-bars-bar"
				data-tone={tone}
				data-height={height}
				className={`block w-full rounded-sm transition-opacity group-hover:opacity-70 ${TONE_CLASS[tone]}`}
				style={{ height: `${height}%` }}
			/>
		</Link>
	);
}
