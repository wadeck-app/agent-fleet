import { Fragment } from 'react';

import { ScrollArea, VerticalStack } from '@wadeck-app/dsl-ui';

import type { StepPanelDensity } from '../commons/StepPanelTypes.js';
import { PANEL_MEASURES } from './PanelMeasures.js';
import type { PanelSection } from './StepPanelSections.js';

/** Every block of the panel stacked in one scrolling, keyboard-focusable body (overlay and drawer layouts). */
export function StackedPanelBody({
	sections,
	density,
}: {
	sections: readonly PanelSection[];
	density: StepPanelDensity;
}) {
	const measures = PANEL_MEASURES[density];
	return (
		<ScrollArea
			fill
			focusable
			ariaLabel="Step details content"
			padding={measures.bodyPadding}
			data-testid="panel-body"
		>
			<VerticalStack gap={measures.blockGap}>
				{sections.map(section => (
					<Fragment key={section.id}>{section.render(true)}</Fragment>
				))}
			</VerticalStack>
		</ScrollArea>
	);
}
