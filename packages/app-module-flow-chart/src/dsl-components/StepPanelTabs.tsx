import { ScrollArea, Tabs } from '@wadeck-app/dsl-ui';

import { PANEL_MEASURES } from './PanelMeasures.js';
import type { StepPanelDensity } from './StepPanelExperiment.js';
import type { PanelSection } from './StepPanelSections.js';

/** The tab to open: the error of a failed step, else the first one (the summary). */
function defaultTab(sections: readonly PanelSection[]): string {
	const first = sections.find(section => section.id === 'error') ?? sections[0];
	if (first === undefined) {
		throw new Error('A step panel always has at least a Summary section.');
	}
	return first.id;
}

/**
 * One block at a time, in the dsl-ui Tabs (roving tabindex, arrow keys, Home and End). Tabs `fill` would scroll its
 * panel but gives it no padding, so the Tabs are not filled: the same padded, focusable ScrollArea as the other
 * layouts holds the strip and the panel and does the only scrolling.
 * The caller gives it `key={step.id}` so another step starts again on its default tab.
 */
export function StepPanelTabs({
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
			<Tabs
				ariaLabel="Step sections"
				defaultTab={defaultTab(sections)}
				tabs={sections.map(section => ({ key: section.id, label: section.title, children: section.render(false) }))}
			/>
		</ScrollArea>
	);
}
