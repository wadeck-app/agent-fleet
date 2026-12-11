import { ButtonAction, HorizontalStack, IconButton, Text } from '@wadeck-app/dsl-ui';
import { useReactFlow } from '@xyflow/react';

import { FIT_OPTIONS } from './ChartViewPlan.js';
import type { LayoutDirection } from './GraphLayout.js';

// dsl-ui >= 2026.12.9-487 reads a STRING icon as an icon name (unknown names show the external-link icon): the text glyphs are passed as
// elements, which dsl-ui renders as they are.
const ZOOM_IN_GLYPH = <>+</>;
const ZOOM_OUT_GLYPH = <>-</>;

/** Above the canvas, not over it: a floating toolbar covers the first steps of the chart. */
export function ChartToolbar({
	direction,
	onToggleDirection,
	onFit,
	hint,
}: {
	direction: LayoutDirection;
	onToggleDirection: () => void;
	onFit: () => void;
	hint: string | undefined;
}) {
	const flow = useReactFlow();
	return (
		<HorizontalStack
			wrap
			align="items-center"
			gap="gap-2"
			justify={hint === undefined ? 'justify-end' : 'justify-between'}
		>
			{hint === undefined ? null : <Text text={hint} tone="muted" size="xs" />}
			<HorizontalStack wrap role="toolbar" ariaLabel="Chart controls" gap="gap-1">
				<IconButton
					icon={ZOOM_IN_GLYPH}
					aria-label="Zoom in"
					variant="secondary"
					size="icon-sm"
					onClick={() => void flow.zoomIn()}
				/>
				<IconButton
					icon={ZOOM_OUT_GLYPH}
					aria-label="Zoom out"
					variant="secondary"
					size="icon-sm"
					onClick={() => void flow.zoomOut()}
				/>
				<ButtonAction
					label="Fit to view"
					variant="secondary"
					size="sm"
					onClick={() => {
						onFit();
						void flow.fitView({ ...FIT_OPTIONS, duration: 200 });
					}}
				/>
				<ButtonAction
					label={direction === 'LR' ? 'Switch to vertical layout' : 'Switch to horizontal layout'}
					variant="secondary"
					size="sm"
					onClick={onToggleDirection}
				/>
			</HorizontalStack>
		</HorizontalStack>
	);
}
