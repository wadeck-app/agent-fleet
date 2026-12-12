import { Collapsible, ScrollArea, VerticalStack } from '@wadeck-app/dsl-ui';

import type { StepPanelDensity } from '../commons/StepPanelTypes.js';
import { PANEL_MEASURES } from './PanelMeasures.js';
import type { PanelSection } from './StepPanelSections.js';

/** Collapsible sections, the error (else the summary) open first. The caller gives it `key={step.id}` so another step starts again from the defaults. */
export function StepPanelAccordion({
	sections,
	density,
}: {
	sections: readonly PanelSection[];
	density: StepPanelDensity;
}) {
	return (
		<ScrollArea
			fill
			focusable
			ariaLabel="Step details content"
			padding={PANEL_MEASURES[density].bodyPadding}
			data-testid="panel-body"
		>
			<VerticalStack gap="gap-1" divided>
				{sections.map(section => (
					<Collapsible key={section.id} title={section.title} defaultOpen={section.openByDefault}>
						{section.render(false)}
					</Collapsible>
				))}
			</VerticalStack>
		</ScrollArea>
	);
}
