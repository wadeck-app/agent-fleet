/**
 * @fork
 * @upstream none
 * @lacks an inline alert line in the danger colour for a refused configuration; Text has no alert role and Alert-like components are block banners
 * @considered Text, Badge, Card, Tooltip
 */
import type { ReactNode } from 'react';

/** The message shown instead of the bars when their props are refused. */
export function RunBarsRefusal({ children }: { children: ReactNode }) {
	return (
		<span role="alert" className="text-xs text-danger-text">
			{children}
		</span>
	);
}
