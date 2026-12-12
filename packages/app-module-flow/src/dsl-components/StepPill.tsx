import { Badge, Tooltip } from '@wadeck-app/dsl-ui';

import { stepHue } from './LogStreamModel.js';
import { orderedName } from './StepNames.js';

/** The coloured badge of a step: order and name, in the hue of its order (dashed for a run event about the step). */
export function StepPill({ stepId, order, event = false }: { stepId: string; order: number | null; event?: boolean }) {
	const hue = stepHue(order);
	const text = orderedName(stepId, order);
	if (hue === null) {
		return (
			// The tooltip repeats the visible text: not read twice by a screen reader.
			<Tooltip content={text} describe={false} shrinkable>
				<Badge label={text} variant="default" tone="subtle" size="xs" />
			</Tooltip>
		);
	}
	if (event) {
		return (
			<Badge
				label={text}
				hue={hue}
				dashed
				size="xs"
				title={`Run event about ${text}`}
				data={{ event: 'true', 'step-hue': hue }}
			/>
		);
	}
	return (
		// The tooltip repeats the visible text: not read twice by a screen reader.
		<Tooltip content={text} describe={false} shrinkable>
			<Badge label={text} hue={hue} size="xs" data={{ 'step-hue': hue }} />
		</Tooltip>
	);
}
