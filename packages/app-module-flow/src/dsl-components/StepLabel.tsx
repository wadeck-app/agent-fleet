import { Badge } from '@wadeck-app/dsl-ui';

import type { Identity } from './LogStreamChoices.js';
import { stepColor, stepHue } from './LogStreamModel.js';
import { displayStepName, orderedName } from './StepNames.js';
import { NoShrinkSlot } from './forks/NoShrinkSlot.js';
import { StepPill } from './forks/StepPill.js';
import { StepTreeRow } from './forks/StepTreeRow.js';
import { TruncatedStepName } from './forks/TruncatedStepName.js';

export interface StepLabelProps {
	identity: Identity;
	stepId: string;
	order: number | null;
	depth: number;
	attempt: number;
	attempts: number;
	/** A run event about the step: its badge is hollow (dashed outline). */
	event?: boolean;
}

/** Who a line belongs to, in the style the identity experiment chose. */
export function StepLabel({ identity, stepId, order, depth, attempt, attempts, event = false }: StepLabelProps) {
	switch (identity) {
		case 'plain':
			return (
				<TruncatedStepName title={displayStepName(stepId)} muted={false}>
					{displayStepName(stepId)}
				</TruncatedStepName>
			);
		case 'badge':
			return <StepPill stepId={stepId} order={order} event={event} />;
		case 'tree': {
			const hue = stepHue(order);
			return (
				<StepTreeRow depth={depth} ruleColor={depth > 0 && hue !== null ? stepColor(hue) : null}>
					<StepPill stepId={stepId} order={order} event={event} />
					{attempts > 1 && attempt >= 1 ? (
						<NoShrinkSlot>
							<Badge label={`try ${attempt}/${attempts}`} variant="warning" tone="subtle" size="sm" />
						</NoShrinkSlot>
					) : null}
				</StepTreeRow>
			);
		}
		case 'stripe':
			return (
				<TruncatedStepName title={displayStepName(stepId)} muted>
					{orderedName(stepId, order)}
				</TruncatedStepName>
			);
		default:
			throw new Error(`Unknown step identity "${String(identity)}": expected plain, badge, tree or stripe.`);
	}
}
