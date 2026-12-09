import type { ReactNode } from 'react';

import { DescriptionList, type Fact } from './DescriptionList.js';

/**
 * @fork
 * @upstream none
 * @lacks the summary block of a step: an outcome sentence with an italic muted basis, then the facts, then the recorded run facts; no dsl-ui component stacks these three with these styles
 * @considered Text, Card, Section, VerticalStack
 */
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
		<div className="flex flex-col gap-3">
			{outcome !== undefined && (
				<p className="text-xs">
					{outcome.text} <span className="italic text-muted">({outcome.basis})</span>
				</p>
			)}
			<DescriptionList facts={facts} wrap="words" />
			{children}
		</div>
	);
}
