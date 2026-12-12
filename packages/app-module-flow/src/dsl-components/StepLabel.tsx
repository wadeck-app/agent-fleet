import { Badge, HorizontalStack, Text, VerticalStack } from '@wadeck-app/dsl-ui';

import type { Identity } from './LogStreamChoices.js';
import { stepHue } from './LogStreamModel.js';
import { displayStepName, orderedName } from './StepNames.js';
import { StepPill } from './StepPill.js';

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

// The indent steps of a stack (3 is 0.75rem, one tree level); a tree deeper than three levels stays at the deepest step.
const DEPTH_INDENT = [undefined, 3, 6, 8] as const;

/** Who a line belongs to, in the style the identity experiment chose. */
export function StepLabel({ identity, stepId, order, depth, attempt, attempts, event = false }: StepLabelProps) {
	switch (identity) {
		case 'plain':
			return <Text text={displayStepName(stepId)} mono truncate />;
		case 'badge':
			return <StepPill stepId={stepId} order={order} event={event} />;
		case 'tree': {
			const hue = stepHue(order);
			return (
				<VerticalStack
					data-depth={String(depth)}
					gap="gap-0"
					indent={DEPTH_INDENT[Math.min(depth, DEPTH_INDENT.length - 1)]}
					ruleHue={depth > 0 && hue !== null ? hue : undefined}
					paddingX={depth > 0 && hue !== null ? 'sm' : undefined}
				>
					{attempts > 1 && attempt >= 1 ? (
						<HorizontalStack gap="gap-1" itemSizes={['shrink', 'auto']}>
							<StepPill stepId={stepId} order={order} event={event} />
							<Badge label={`try ${attempt}/${attempts}`} variant="warning" tone="subtle" size="sm" />
						</HorizontalStack>
					) : (
						<StepPill stepId={stepId} order={order} event={event} />
					)}
				</VerticalStack>
			);
		}
		case 'stripe':
			return <Text text={orderedName(stepId, order)} mono truncate tone="muted" size="xs" />;
		default:
			throw new Error(`Unknown step identity "${String(identity)}": expected plain, badge, tree or stripe.`);
	}
}
