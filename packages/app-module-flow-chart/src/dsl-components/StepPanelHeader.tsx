import { Badge, ButtonAction, HorizontalStack, Text, VerticalStack } from '@wadeck-app/dsl-ui';
import type { BadgeVariant } from '@wadeck-app/dsl-ui';

import type { NodeLookKey } from '../commons/NodeLookKey.js';

/** The status badge of the panel: the colour of the status, never the only carrier (the word stays). */
const BADGE_VARIANTS: Record<NodeLookKey, BadgeVariant> = {
	completed: 'success',
	failed: 'danger',
	running: 'info',
	pending: 'default',
	none: 'default',
	skipped: 'default',
	'not-reached': 'default',
};

/** Name, id, status and Close of the step shown in the panel. */
export function StepPanelHeader({
	label,
	subtitle,
	badge,
	onClose,
}: {
	/** Name of the step. */
	label: string;
	/** Id of the step, shown under the name when it differs from it. */
	subtitle: string | undefined;
	/** `look` is the status look (see NodeAppearance.ts). */
	badge: { label: string; look: NodeLookKey };
	onClose: () => void;
}) {
	return (
		<HorizontalStack justify="justify-between" align="items-start" gap="gap-2">
			<VerticalStack gap="gap-1" align="items-start">
				<Text text={label} size="base" weight="semibold" wrap="words" />
				{subtitle !== undefined && <Text text={subtitle} mono tone="muted" size="xs" wrap="anywhere" />}
				<Badge label={badge.label} variant={BADGE_VARIANTS[badge.look]} />
			</VerticalStack>
			<ButtonAction label="Close" variant="secondary" size="sm" onClick={onClose} />
		</HorizontalStack>
	);
}
