import { Card, ListRowGroup } from '@wadeck-app/dsl-ui';

import { formatSpan, spanBar, stepColor, stepHue } from './LogStreamModel.js';
import type { LogStreamStep } from './LogStreamProps.js';
import { StepIndexRow } from './StepIndexRow.js';
import { displayStepName } from './StepNames.js';
import { StickyBelowShellBar } from './forks/StickyBelowShellBar.js';

function linesText(count: number): string {
	return `${count} ${count === 1 ? 'line' : 'lines'}`;
}

export interface StepRailProps {
	steps: readonly LogStreamStep[];
	runDurationMs: number;
	activeStep: string | null;
	/** Step ids that have a line (or a section) on the current page: the others can only be filtered. */
	onPage: ReadonlySet<string>;
	onSelect: (stepId: string) => void;
}

/**
 * Sticky index of the whole run, on the left of the lines: every step in tree and execution order with its status,
 * its line count and a bar placing it on the time line of the run (a running step ends at the right edge). A click
 * scrolls to the step on this page, or filters the log to it when the page has no line of it.
 */
export function StepRail({ steps, runDurationMs, activeStep, onPage, onSelect }: StepRailProps) {
	return (
		<StickyBelowShellBar look="rail">
			<Card padding="none" shadow={false}>
				<ListRowGroup ariaLabel="Step index">
					{steps.map(step => {
						const bar = spanBar(step, runDurationMs);
						const hue = stepHue(step.order);
						const here = onPage.has(step.stepId);
						return (
							<StepIndexRow
								key={step.stepId}
								ariaLabel={`${displayStepName(step.stepId)}, ${step.status}, ${linesText(step.lineCount)}`}
								active={activeStep === step.stepId}
								here={here}
								title={here ? 'Scroll to this step' : 'Not on this page: show only this step'}
								onSelect={() => onSelect(step.stepId)}
								status={step.status}
								depth={step.depth}
								order={step.order}
								name={displayStepName(step.stepId)}
								lineCount={step.lineCount}
								bar={
									bar === null || hue === null
										? null
										: { left: bar.left, width: bar.width, color: stepColor(hue) }
								}
								duration={step.durationMs === null ? null : formatSpan(step.durationMs)}
							/>
						);
					})}
				</ListRowGroup>
			</Card>
		</StickyBelowShellBar>
	);
}
