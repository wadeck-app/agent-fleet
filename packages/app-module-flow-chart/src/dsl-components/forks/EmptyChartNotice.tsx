import type { ReactNode } from 'react';

/**
 * @fork
 * @upstream none
 * @lacks a bordered surface block with a status role that says a chart has nothing to draw; Notice has no neutral surface look with this padding
 * @considered Notice, Card, Section
 */
export function EmptyChartNotice({ children }: { children: ReactNode }) {
	return (
		<div className="rounded-lg border border-border bg-surface p-6 text-sm text-content" role="status">
			{children}
		</div>
	);
}
