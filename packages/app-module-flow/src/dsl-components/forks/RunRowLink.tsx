/**
 * @fork
 * @upstream none
 * @lacks a list item that is one full-width link laying its cells in a row with a hover background; Link is inline text and no dsl-ui list item exists
 * @considered Link, DataTable, HorizontalStack
 */
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';

/** One row of the run list: a list item whose whole line links to `to`. */
export function RunRowLink({ to, children }: { to: string; children: ReactNode }) {
	return (
		<li className="min-w-0">
			<Link to={to} className="flex min-w-0 items-center gap-2 px-2 py-1.5 text-sm hover:bg-surface-hover">
				{children}
			</Link>
		</li>
	);
}
