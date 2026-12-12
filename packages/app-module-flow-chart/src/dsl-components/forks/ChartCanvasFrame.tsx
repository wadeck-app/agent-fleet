import type { ReactNode } from 'react';

/**
 * @fork
 * @upstream ClippedCanvas
 * @lacks the clipped, bordered frame of a node-and-edge canvas with a caller-set height and a test id; Card does not take a height nor clip its content
 * @considered Card, ScrollArea, Section
 */
export function ChartCanvasFrame({ height, children }: { height: number; children: ReactNode }) {
	return (
		<div
			className="relative min-h-[420px] overflow-hidden rounded-lg border border-border bg-bg"
			style={{ height }}
			data-testid="chart-canvas"
		>
			{children}
		</div>
	);
}
