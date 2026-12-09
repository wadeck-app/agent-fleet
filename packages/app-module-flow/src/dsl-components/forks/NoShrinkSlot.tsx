/**
 * @fork
 * @upstream none
 * @lacks a wrapper that keeps its content from shrinking inside a flex row, with an optional tooltip; HorizontalStack has no per-child shrink option
 * @considered HorizontalStack, Tooltip, Badge
 */
import type { ReactNode } from 'react';

/** Keeps its content at its natural width inside a flex row; `title` is the tooltip (undefined: no attribute). */
export function NoShrinkSlot({ title, children }: { title?: string | undefined; children: ReactNode }) {
	return (
		<span className="shrink-0" title={title}>
			{children}
		</span>
	);
}
