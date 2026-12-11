import { Tabs } from '@wadeck-app/dsl-ui';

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
 * One block at a time, in the dsl-ui Tabs (roving tabindex, arrow keys, Home and End; the panel is a tab stop and scrolls).
 * The caller gives it `key={step.id}` so another step starts again on its default tab.
 */
export function StepPanelTabs({ sections }: { sections: readonly PanelSection[] }) {
	return (
		<Tabs
			fill
			ariaLabel="Step sections"
			defaultTab={defaultTab(sections)}
			tabs={sections.map(section => ({ key: section.id, label: section.title, children: section.render(false) }))}
		/>
	);
}
