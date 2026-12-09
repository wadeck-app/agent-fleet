import type { ReactNode, Ref } from 'react';

/**
 * @fork
 * @upstream none
 * @lacks a shrinkable flex column that exposes its DOM node, whose measured width plans the layout of the chart; VerticalStack does not forward a ref to its element
 * @considered VerticalStack, SplitLayout, PageSection
 */
export function ChartColumn({ columnRef, children }: { columnRef: Ref<HTMLDivElement>; children: ReactNode }) {
	return (
		<div ref={columnRef} className="flex min-w-0 flex-1 flex-col gap-2">
			{children}
		</div>
	);
}
