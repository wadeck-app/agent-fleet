/**
 * @fork
 * @upstream none
 * @lacks a bordered list with rounded corners and a divider between rows that lets its rows shrink; Card has no list semantics and DataTable columns never shrink under their content
 * @considered DataTable, Card, Divider, VerticalStack
 */
import type { ReactNode } from 'react';

/** The bordered list that holds the run rows. */
export function RunListFrame({ children }: { children: ReactNode }) {
	return (
		<ul className="min-w-0 divide-y divide-border overflow-hidden rounded-md border border-border">{children}</ul>
	);
}
