import { useEffect, useRef } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';

import type { FlowGraphNode } from 'flow-core';

import { nodeStyle } from './NodeAppearance.js';
import type { StepPanelDensity, StepPanelLayout } from './StepPanelExperiment.js';
import { type PanelSection, buildPanelSections } from './StepPanelSections.js';
import { DENSITY_CLASSES, panelBodyClass } from './forks/PanelDensity.js';
import { StackedPanelBody } from './forks/StackedPanelBody.js';
import { StepPanelAccordion } from './forks/StepPanelAccordion.js';
import { StepPanelFrame } from './forks/StepPanelFrame.js';
import { StepPanelTabs } from './forks/StepPanelTabs.js';

interface StepDetailsPanelProps {
	step: FlowGraphNode;
	/** Label of any step of the graph, for the data-flow links. */
	labelOf: (stepId: string) => string;
	onSelectStep: (stepId: string) => void;
	onClose: () => void;
	/** The logs page of the run opened on this step; absent for a definition drawn without a run. */
	logsPath: string | undefined;
	layout: StepPanelLayout;
	density: StepPanelDensity;
}

/** The body under the header: every block stacked (overlay, drawer), one tab at a time, or collapsible sections. */
function bodyFor(
	layout: StepPanelLayout,
	stepId: string,
	sections: readonly PanelSection[],
	density: StepPanelDensity
): ReactNode {
	switch (layout) {
		// The key restarts the tab / open sections from their defaults when another step is shown.
		case 'tabs':
			return (
				<StepPanelTabs key={stepId} sections={sections} bodyClass={panelBodyClass(DENSITY_CLASSES[density])} />
			);
		case 'accordion':
			return (
				<StepPanelAccordion
					key={stepId}
					sections={sections}
					bodyClass={panelBodyClass(DENSITY_CLASSES[density])}
				/>
			);
		case 'overlay':
		case 'drawer':
			return <StackedPanelBody sections={sections} density={density} />;
		default:
			throw new Error(
				`Unknown step panel layout '${String(layout)}': add it to bodyFor in StepDetailsPanel.tsx.`
			);
	}
}

/**
 * The facts of the selected step. The caller renders it only while a step is selected, so it never takes room from
 * the chart. Whatever the layout, it never grows past its frame: the header (name, status, close) stays and the
 * body scrolls. It takes the focus when it opens or shows another step, and Escape inside it closes it.
 */
export function StepDetailsPanel({
	step,
	labelOf,
	onSelectStep,
	onClose,
	logsPath,
	layout,
	density,
}: StepDetailsPanelProps) {
	const panelRef = useRef<HTMLElement>(null);
	useEffect(() => {
		const panel = panelRef.current;
		if (panel === null) {
			return;
		}
		panel.focus({ preventScroll: true });
		// On a narrow window the panel sits under the chart, out of sight: bring it into view. Beside the chart it already is, and the page must not jump.
		if (panel.getBoundingClientRect().top >= window.innerHeight) {
			panel.scrollIntoView({ block: 'nearest' });
		}
	}, [step.id]);
	const style = nodeStyle(step);
	const sections = buildPanelSections({ step, labelOf, onSelectStep, logsPath, density: DENSITY_CLASSES[density] });
	const onKeyDown = (event: KeyboardEvent) => {
		if (event.key === 'Escape') {
			event.stopPropagation();
			onClose();
		}
	};
	return (
		<StepPanelFrame
			panelRef={panelRef}
			layout={layout}
			density={density}
			onKeyDown={onKeyDown}
			label={step.label}
			subtitle={step.label !== step.id ? step.id : undefined}
			badge={{ glyph: style.glyph, label: style.label, nodeClass: style.nodeClass }}
			onClose={onClose}
		>
			{bodyFor(layout, step.id, sections, density)}
		</StepPanelFrame>
	);
}
