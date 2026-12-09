/**
 * @fork
 * @upstream none
 * @lacks a small muted status note under a chart; Text has no status role nor this compact size
 * @considered Text, Badge, Tooltip
 */
import type { ReactNode } from 'react';

/** The note under the bars saying that the source cut the list of runs. */
export function RunBarsNote({ children }: { children: ReactNode }) {
	return (
		<p role="status" className="px-1 pt-0.5 text-[11px] leading-3 text-muted">
			{children}
		</p>
	);
}
