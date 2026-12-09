import type { NodeProps } from '@xyflow/react';

import { nodeStyle } from './NodeAppearance.js';
import type { StepNode } from './ToFlowElements.js';
import { StepNodeCard } from './forks/StepNodeCard.js';
import { SubStepToggle } from './forks/SubStepToggle.js';

/**
 * One step. The status is carried by the border and fill AND by a glyph and a word, so it reads without color.
 * A retry loop leaves from and returns to the side opposite to the flow (bottom when the flow runs left to right).
 */
export function FlowStepNode({ data, selected }: NodeProps<StepNode>) {
	const { step, direction, tree, onToggleCollapse } = data;
	const style = nodeStyle(step);
	const ordinal = step.path?.ordinal;
	const details = [
		step.durationLabel,
		step.attempts !== undefined && step.attempts > 1
			? `${step.attempts} attempts${step.path?.attemptKind ? ` (${step.path.attemptKind})` : ''}`
			: undefined,
	]
		.filter(Boolean)
		.join(' - ');

	return (
		<StepNodeCard
			stepId={step.id}
			label={step.label}
			kind={step.kind}
			status={step.status}
			outcome={step.path?.outcome}
			ariaLabel={`${step.label}, ${style.label}${ordinal === undefined ? '' : `, run order ${ordinal}`}`}
			nodeClass={style.nodeClass}
			glyph={style.glyph}
			statusLabel={style.label}
			ordinal={ordinal}
			details={details}
			selected={selected}
			horizontal={direction === 'LR'}
			toggle={
				tree.childCount > 0 && (
					<SubStepToggle
						label={step.label}
						tree={tree}
						onToggle={onToggleCollapse ? () => onToggleCollapse(step.id) : undefined}
					/>
				)
			}
		/>
	);
}
