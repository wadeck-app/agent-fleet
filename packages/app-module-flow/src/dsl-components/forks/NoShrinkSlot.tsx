/**
 * @fork
 * @upstream none
 * @lacks a wrapper that keeps its content from shrinking inside a flex row; HorizontalStack `itemSizes` has fixed and flex but no natural-width (auto) size in 508
 * @considered HorizontalStack, Badge
 */
import type { ReactNode } from 'react';

/** Keeps its content at its natural width inside a flex row. */
export function NoShrinkSlot({ children }: { children: ReactNode }) {
	return <span className="shrink-0">{children}</span>;
}
