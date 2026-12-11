import { Text } from '@wadeck-app/dsl-ui';

import { StepPill } from './forks/StepMarks.js';

/** The inside of a step chip: the pill of the step followed by its muted line count, in the one inline run of the chip's button. */
export function StepChipLabel({ stepId, order, count }: { stepId: string; order: number | null; count: number }) {
	return (
		<>
			<StepPill stepId={stepId} order={order} /> <Text tone="muted" text={String(count)} />
		</>
	);
}
