/**
 * @fork
 * @upstream none
 * @lacks a small muted caption with a bottom margin; Text has no margin option
 * @considered Text, Badge, Tooltip
 */
import type { ReactNode } from 'react';

/** Says what the time column shows. */
export function TimeCaption({ children }: { children: ReactNode }) {
	return <p className="mb-1 text-xs text-muted">{children}</p>;
}
