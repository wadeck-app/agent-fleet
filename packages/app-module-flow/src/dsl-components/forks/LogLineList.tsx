/**
 * @fork
 * @upstream none
 * @lacks an ordered list with a label and a divider between its items; VerticalStack renders no list element and Divider is a separate node
 * @considered VerticalStack, Divider, Section
 */
import type { ReactNode } from 'react';

/** The list of the lines of a section or of the page. */
export function LogLineList({ children }: { children: ReactNode }) {
	return (
		<ol aria-label="Log lines" className="divide-y divide-border">
			{children}
		</ol>
	);
}
