import type { ReactNode } from 'react';

import { DateText } from '@wadeck-app/dsl-ui';
import type { FlowGraphNode } from 'flow-core';

import { ErrorTextBlock } from './ErrorTextBlock.js';
import { InputsSection } from './InputsSection.js';
import { LinksSection } from './LinksSection.js';
import { OutputsSection } from './OutputsSection.js';
import { RunFactsSection } from './RunFactsSection.js';
import { describeStep } from './StepDetails.js';
import { describeIO } from './StepIODetails.js';
import { StepSummary } from './StepSummary.js';

export type PanelSectionId = 'summary' | 'error' | 'inputs' | 'links' | 'outputs';

/** One block of the panel; the layouts decide how to show the list (stacked, one tab each, collapsible). */
export interface PanelSection {
	id: PanelSectionId;
	title: string;
	/** `showHeading` is false where the tab or the accordion header already names the block. */
	render: (showHeading: boolean) => ReactNode;
	/** The accordion opens it first: the error when there is one, else the summary. */
	openByDefault: boolean;
}

export interface PanelSectionsInput {
	step: FlowGraphNode;
	/** Label of any step of the graph, for the data-flow links. */
	labelOf: (stepId: string) => string;
	onSelectStep: (stepId: string) => void;
	/** The logs page of the run opened on this step; absent for a definition drawn without a run. */
	logsPath: string | undefined;
	/** Tallest a captured output or error block gets before it scrolls (CSS length). */
	blockMaxHeight: string;
}

/** The blocks of the panel of a step, in reading order; a block without content is left out. */
export function buildPanelSections({
	step,
	labelOf,
	onSelectStep,
	logsPath,
	blockMaxHeight,
}: PanelSectionsInput): PanelSection[] {
	const { rows, error, outcome } = describeStep(step);
	const io = describeIO(step, labelOf);
	const sections: PanelSection[] = [
		{
			id: 'summary',
			title: 'Summary',
			openByDefault: error === undefined,
			render: () => (
				<StepSummary
					outcome={outcome}
					facts={rows.map(row => ({
						label: row.label,
						title: row.title,
						value: row.isDate === true ? <DateText value={row.value} dateStyle="long" /> : row.value,
					}))}
				>
					{io !== undefined && <RunFactsSection view={io} />}
				</StepSummary>
			),
		},
	];
	if (error !== undefined) {
		sections.push({
			id: 'error',
			title: 'Error',
			openByDefault: true,
			render: showHeading => (
				<ErrorTextBlock error={error} maxHeight={blockMaxHeight} showHeading={showHeading} />
			),
		});
	}
	if (io !== undefined) {
		sections.push({
			id: 'inputs',
			title: 'Inputs',
			openByDefault: false,
			render: showHeading => (
				<InputsSection view={io} showHeading={showHeading} blockMaxHeight={blockMaxHeight} />
			),
		});
	}
	const hasLinks = io !== undefined && (io.usesOutputOf.length > 0 || io.usedBy.length > 0);
	if (hasLinks || logsPath !== undefined) {
		sections.push({
			id: 'links',
			title: 'Links',
			openByDefault: false,
			render: () => <LinksSection view={io} onSelectStep={onSelectStep} logsPath={logsPath} />,
		});
	}
	if (io !== undefined) {
		sections.push({
			id: 'outputs',
			title: 'Outputs',
			openByDefault: false,
			render: showHeading => (
				<OutputsSection view={io} showHeading={showHeading} blockMaxHeight={blockMaxHeight} />
			),
		});
	}
	return sections;
}
