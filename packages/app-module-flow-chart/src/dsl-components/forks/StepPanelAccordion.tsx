/**
 * @fork
 * @upstream none
 * @lacks the scrolling body of the accordion: a focusable (tabIndex 0), named, test-addressable column that scrolls under the panel header with a density padding class from the caller; ScrollArea takes none of tabIndex, aria-label, data-testid, and business components may not carry the classes
 * @considered ScrollArea, VerticalStack, Section
 */
import { Collapsible, VerticalStack } from '@wadeck-app/dsl-ui';

import type { PanelSection } from '../StepPanelSections.js';

/** Collapsible sections, the error (else the summary) open first. The caller gives it `key={step.id}` so another step starts again from the defaults. */
export function StepPanelAccordion({ sections, bodyClass }: { sections: readonly PanelSection[]; bodyClass: string }) {
	return (
		<div className={bodyClass} data-testid="panel-body" tabIndex={0} aria-label="Step details content">
			<VerticalStack gap="gap-1">
				{sections.map(section => (
					<Collapsible key={section.id} title={section.title} defaultOpen={section.openByDefault}>
						{section.render(false)}
					</Collapsible>
				))}
			</VerticalStack>
		</div>
	);
}
