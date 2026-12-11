/**
 * @fork
 * @upstream none
 * @lacks a chart bar that is a link taking the whole column height, dimming on hover and ringed on keyboard focus; the dsl-ui Chart bars are not links
 * @considered Chart, Link, Progress, Tooltip
 */
import { Link } from 'react-router-dom';

export type RunBarsTone = 'completed' | 'failed';

const TONE_CLASS: Record<RunBarsTone, string> = {
	completed: 'bg-success',
	failed: 'bg-danger',
};

// The link takes the whole height of its half column, so a short bar is easy to hit; the coloured bar inside dims on hover
// and the link shows a ring on keyboard focus.
const LINK_CLASSES =
	'group flex h-full w-full max-w-4 items-end rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-primary';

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
