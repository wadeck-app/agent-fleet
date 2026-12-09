/**
 * @fork
 * @upstream none
 * @lacks a small muted text, optionally pushed to the right end of a flex row; Text has no auto-margin option
 * @considered Text, HorizontalStack, Badge
 */
import type { ReactNode } from 'react';

/** Small muted text; `end` pushes it to the right end of the row. */
export function HeaderCaption({ end, children }: { end: boolean; children: ReactNode }) {
	return <span className={end ? 'ml-auto text-xs text-muted' : 'text-xs text-muted'}>{children}</span>;
}
