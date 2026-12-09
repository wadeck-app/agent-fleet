import { ButtonLink, HorizontalStack, VerticalStack } from '@wadeck-app/dsl-ui';

import type { IOView } from './StepIODetails.js';
import { IOLinkList } from './forks/IOLinkList.js';
import { LabelledSection } from './forks/LabelledSection.js';

/** Steps this one reads from and steps that read it; the Logs link of the step comes after them. */
export function LinksSection({
	view,
	onSelectStep,
	logsPath,
}: {
	view: IOView | undefined;
	onSelectStep: (stepId: string) => void;
	logsPath: string | undefined;
}) {
	const linked = view !== undefined && (view.usesOutputOf.length > 0 || view.usedBy.length > 0);
	return (
		<VerticalStack gap="gap-2">
			{linked && (
				<LabelledSection label="Data flow">
					<IOLinkList title="Uses output of" links={view.usesOutputOf} onSelectStep={onSelectStep} />
					<IOLinkList title="Used by" links={view.usedBy} onSelectStep={onSelectStep} />
				</LabelledSection>
			)}
			{logsPath !== undefined && (
				<HorizontalStack gap="gap-2">
					<ButtonLink to={logsPath} label="Logs of this step" variant="secondary" size="sm" />
				</HorizontalStack>
			)}
		</VerticalStack>
	);
}
