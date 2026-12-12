import { Tabs, VerticalStack } from '@wadeck-app/dsl-ui';

import type { StepPanelDensity } from '../commons/StepPanelTypes.js';
import { PANEL_MEASURES } from './PanelMeasures.js';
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
 * One block at a time, in the dsl-ui Tabs (roving tabindex, arrow keys, Home and End). Tabs `fill` pins the strip and
 * scrolls only the padded panel, which is the focus stop (named by its active tab). A filled stack gives the Tabs the room left in the panel frame. The caller gives it `key={step.id}` so another step starts
 * again on its default tab.
 */
export function StepPanelTabs({ sections, density }: { sections: readonly PanelSection[]; density: StepPanelDensity }) {
	return (
		<VerticalStack fill gap="gap-0" data-testid="panel-body">
			<Tabs
				fill
				// Compact tabs: the five labels of a failed step must fit the narrow panel (the strip neither wraps nor scrolls).
				size="sm"
				ariaLabel="Step sections"
				padding={PANEL_MEASURES[density].bodyPadding}
				defaultTab={defaultTab(sections)}
				tabs={sections.map(section => ({
					key: section.id,
					label: section.title,
					children: section.render(false),
				}))}
			/>
		</VerticalStack>
	);
}
