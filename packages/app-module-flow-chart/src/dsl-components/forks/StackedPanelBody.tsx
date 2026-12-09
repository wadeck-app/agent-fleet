import type { StepPanelDensity } from '../StepPanelExperiment.js';
import type { PanelSection } from '../StepPanelSections.js';
import { DENSITY_CLASSES, PANEL_BODY_SCROLL_CLASS } from './PanelDensity.js';

/**
 * @fork
 * @upstream none
 * @lacks a focusable scrolling column that stacks every block of a step panel with a density-driven padding and gap; VerticalStack does not scroll nor take a focus stop
 * @considered VerticalStack, Section, Card
 */
export function StackedPanelBody({
	sections,
	density,
}: {
	sections: readonly PanelSection[];
	density: StepPanelDensity;
}) {
	const classes = DENSITY_CLASSES[density];
	return (
		<div
			data-testid="panel-body"
			tabIndex={0}
			aria-label="Step details content"
			className={`${PANEL_BODY_SCROLL_CLASS} ${classes.padding} flex flex-col ${classes.gap}`}
		>
			{sections.map(section => (
				<div key={section.id}>{section.render(true)}</div>
			))}
		</div>
	);
}
