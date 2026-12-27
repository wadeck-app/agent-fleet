import { ButtonAction, HorizontalStack, Text, VerticalStack } from '@wadeck-app/dsl-ui';

import type { IOLinkView } from './StepIODetails.js';

/** Steps linked through a reference to an output; the name selects the step in the chart. */
export function IOLinkList({
	title,
	links,
	onSelectStep,
}: {
	title: string;
	links: IOLinkView[];
	onSelectStep: (stepId: string) => void;
}) {
	if (links.length === 0) {
		return null;
	}
	return (
		<VerticalStack gap="gap-1">
			<Text text={title} tone="muted" size="xs" weight="semibold" />
			<VerticalStack as="ul" gap="gap-1">
				{links.map(link => (
					<HorizontalStack key={link.stepId} as="li" wrap gap="gap-2" align="items-center">
						<ButtonAction
							label={link.label}
							variant="secondary"
							size="sm"
							onClick={() => onSelectStep(link.stepId)}
						/>
						<Text text={`(${link.detail})`} tone="muted" size="xs" />
					</HorizontalStack>
				))}
			</VerticalStack>
		</VerticalStack>
	);
}
