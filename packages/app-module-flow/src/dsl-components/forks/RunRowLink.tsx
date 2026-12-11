/**
 * @fork
 * @upstream LinkRow
 * @lacks a list row that is a router link: one full-width link with a hover tint, as a list item of a bordered list; ListRow is a button (no `to`) and Link is inline text
 * @considered ListRow, ListRowGroup, Link, ButtonLink, VerticalStack
 */
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';

/** One row of the run list: a list item whose whole line links to `to`. */
export function RunRowLink({ to, children }: { to: string; children: ReactNode }) {
	return (
		<li className="min-w-0">
			<Link to={to} className="block min-w-0 px-2 py-1.5 text-sm hover:bg-surface-hover">
				{children}
			</Link>
		</li>
	);
}
