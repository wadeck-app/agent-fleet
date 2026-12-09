import { ButtonAction, IconButton } from '@wadeck-app/dsl-ui';
import { useReactFlow } from '@xyflow/react';

import { FIT_OPTIONS } from './ChartViewPlan.js';
import type { LayoutDirection } from './GraphLayout.js';
import { HintedToolbar } from './forks/HintedToolbar.js';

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
		<HintedToolbar hint={hint} label="Chart controls">
			<IconButton
				icon="+"
				aria-label="Zoom in"
				variant="secondary"
				size="icon-sm"
				onClick={() => void flow.zoomIn()}
			/>
			<IconButton
				icon="-"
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
		</HintedToolbar>
	);
}
