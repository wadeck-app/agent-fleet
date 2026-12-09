/**
 * @fork
 * @upstream none
 * @lacks a small muted caption on the left and a group of actions on the right of one row; HorizontalStack has no space-between option
 * @considered HorizontalStack, Text, ButtonAction
 */
import type { ReactNode } from 'react';

/** A caption and, at the right end, the `children` actions. */
export function SectionsToolbar({ caption, children }: { caption: string; children: ReactNode }) {
	return (
		<div className="flex items-center justify-between gap-2 text-xs text-muted">
			<span>{caption}</span>
			<span className="flex gap-1">{children}</span>
		</div>
	);
}
