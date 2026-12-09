import { ChipButton } from '@wadeck-app/dsl-ui';

import { LOG_LEVELS, type LogStreamStep } from './LogStreamProps.js';
import { displayStepName } from './StepNames.js';
import type { UrlLogFilter } from './UrlLogFilter.js';
import { ChipRow } from './forks/ChipRow.js';
import { StepChipContent } from './forks/StepChipContent.js';
import { StepChipStrip } from './forks/StepChipStrip.js';
import { StepPill } from './forks/StepPill.js';

function linesText(count: number): string {
	return `${count} ${count === 1 ? 'line' : 'lines'}`;
}

/**
 * Sticky strip above the lines: one chip per step that logged (with its line count over the whole run) and one per
 * level. A click filters the log through the URL; a click on the active chip clears the filter.
 */
export function StepChips({ steps, filter }: { steps: readonly LogStreamStep[]; filter: UrlLogFilter }) {
	const shown = steps.filter(step => step.lineCount > 0 || step.stepId === filter.step);
	return (
		<StepChipStrip>
			<ChipRow label="Steps">
				<ChipButton active={filter.step === null} aria-label="All steps" onClick={() => filter.setStep(null)}>
					All steps
				</ChipButton>
				{shown.map(step => (
					<ChipButton
						key={step.stepId}
						active={filter.step === step.stepId}
						aria-label={`${displayStepName(step.stepId)}, ${linesText(step.lineCount)}`}
						onClick={() => filter.setStep(filter.step === step.stepId ? null : step.stepId)}
					>
						<StepChipContent
							pill={<StepPill stepId={step.stepId} order={step.order} />}
							count={step.lineCount}
						/>
					</ChipButton>
				))}
			</ChipRow>
			<ChipRow label="Levels">
				<ChipButton active={filter.level === null} aria-label="Any level" onClick={() => filter.setLevel(null)}>
					Any level
				</ChipButton>
				{LOG_LEVELS.map(level => (
					<ChipButton
						key={level}
						active={filter.level === level}
						aria-label={level}
						onClick={() => filter.setLevel(filter.level === level ? null : level)}
					>
						{level}
					</ChipButton>
				))}
			</ChipRow>
		</StepChipStrip>
	);
}
