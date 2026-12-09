/**
 * @fork
 * @upstream none
 * @lacks a labelled navigation landmark that wraps chips on several lines; HorizontalStack renders no nav element and takes no aria-label
 * @considered FilterChips, HorizontalStack, ChipButton
 */
import type { ReactNode } from 'react';

/** A wrapping row of chips announced as a navigation named `label`. */
export function ChipRow({ label, children }: { label: string; children: ReactNode }) {
	return (
		<nav aria-label={label} className="flex flex-wrap gap-1">
			{children}
		</nav>
	);
}
