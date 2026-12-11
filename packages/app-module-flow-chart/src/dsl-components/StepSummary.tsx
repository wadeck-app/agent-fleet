import type { ReactNode } from 'react';

import { Text, VerticalStack } from '@wadeck-app/dsl-ui';

import { DescriptionList, type Fact } from './forks/DescriptionList.js';

/** The summary block of a step: an outcome sentence with its basis, then the facts, then what the caller adds (the recorded run facts). */
export function StepSummary({
	outcome,
	facts,
	children,
}: {
	outcome: { text: string; basis: string } | undefined;
	facts: readonly Fact[];
	children?: ReactNode;
}) {
	return (
		<VerticalStack gap="gap-3">
			{outcome !== undefined && (
				<Text text={`${outcome.text} `} size="xs">
					<Text text={`(${outcome.basis})`} tone="muted" size="xs" />
				</Text>
			)}
			<DescriptionList facts={facts} wrap="words" />
			{children}
		</VerticalStack>
	);
}
