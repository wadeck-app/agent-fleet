import { ButtonAction, ButtonLink, HorizontalStack, Text, VerticalStack } from '@wadeck-app/dsl-ui';

import type { IOLinkView, IOView } from './StepIODetails.js';

/** Steps linked through a reference to an output; the name selects the step in the chart. */
function IOLinkList({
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
				<VerticalStack as="section" ariaLabel="Data flow" gap="gap-2">
					<IOLinkList title="Uses output of" links={view.usesOutputOf} onSelectStep={onSelectStep} />
					<IOLinkList title="Used by" links={view.usedBy} onSelectStep={onSelectStep} />
				</VerticalStack>
			)}
			{logsPath !== undefined && (
				<HorizontalStack gap="gap-2">
					<ButtonLink to={logsPath} label="Logs of this step" variant="secondary" size="sm" />
				</HorizontalStack>
			)}
		</VerticalStack>
	);
}
