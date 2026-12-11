import { HorizontalStack, IconButton, Text } from '@wadeck-app/dsl-ui';

import type { StepTreeData } from './ToFlowElements.js';

/** "3 sub-steps" on a parent, with the chevron that folds them when the chart allows it. */
export function SubStepToggle({
	label,
	tree,
	onToggle,
}: {
	label: string;
	tree: StepTreeData;
	onToggle: (() => void) | undefined;
}) {
	const count = `${tree.childCount} sub-step${tree.childCount === 1 ? '' : 's'}`;
	return (
		<HorizontalStack align="items-center" gap="gap-1">
			{tree.toggleable && onToggle !== undefined && (
				<IconButton
					icon={tree.collapsed ? 'chevron-right' : 'chevron-down'}
					aria-label={`${tree.collapsed ? 'Expand' : 'Collapse'} ${count} of ${label}`}
					aria-expanded={!tree.collapsed}
					size="icon-xs"
					onClick={event => {
						event.stopPropagation();
						onToggle();
					}}
				/>
			)}
			<Text text={count} tone="muted" size="xs" wrap="never" />
		</HorizontalStack>
	);
}
