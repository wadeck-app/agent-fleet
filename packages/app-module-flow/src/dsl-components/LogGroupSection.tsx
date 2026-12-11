import type { ReactNode } from 'react';

import { Badge, Collapsible, HorizontalStack, Text } from '@wadeck-app/dsl-ui';

import type { Identity } from './LogStreamChoices.js';
import { type LogGroup, formatSpan, spanBar, stepColor, stepHue } from './LogStreamModel.js';
import { type LogStepStatus, type LogStreamStep } from './LogStreamProps.js';
import { StepLabel } from './StepLabel.js';
import { displayStepName } from './StepNames.js';
import { SectionFrame } from './forks/SectionFrame.js';
import { SpanBar } from './forks/SpanBar.js';

const STATUS_BADGE: Record<LogStepStatus, 'default' | 'info' | 'success' | 'danger' | 'warning'> = {
	pending: 'default',
	queued: 'default',
	're-queued': 'warning',
	unknown: 'default',
	running: 'info',
	completed: 'success',
	skipped: 'default',
	failed: 'danger',
};

// Widest the step label may grow in the header, in rem.
const STEP_REM = 14;

function plural(count: number, word: string): string {
	return `${count} ${word}${count === 1 ? '' : 's'}`;
}

export interface LogGroupSectionProps {
	group: LogGroup;
	/** The index row of the step; undefined for a step the record does not know. */
	step: LogStreamStep | undefined;
	identity: Identity;
	byAttempt: boolean;
	runDurationMs: number;
	open: boolean;
	onToggle: () => void;
	/** Marks the section as the place to scroll to for its step. */
	anchor: boolean;
	children: ReactNode;
}

function sectionName(group: LogGroup, byAttempt: boolean): string {
	const name = `Step ${displayStepName(group.stepId ?? '')}`;
	return byAttempt && group.attempt !== null && group.attempt > 0 ? `${name} attempt ${group.attempt}` : name;
}

// Span of the lines of the section, the only duration an attempt has (the record keeps the whole step).
function attemptSpan(group: LogGroup): number {
	const offsets = group.entries.map(entry => entry.offsetMs);
	return Math.max(...offsets) - Math.min(...offsets);
}

/** A collapsible section of the log: the header names the step (and the attempt), counts its lines and problems. */
export function LogGroupSection({
	group,
	step,
	identity,
	byAttempt,
	runDurationMs,
	open,
	onToggle,
	anchor,
	children,
}: LogGroupSectionProps) {
	const bar = !byAttempt && step !== undefined ? spanBar(step, runDurationMs) : null;
	const hue = stepHue(group.order);
	const isFinalAttempt = group.attempt === null || group.attempt === group.attempts;
	return (
		<SectionFrame
			label={sectionName(group, byAttempt)}
			stepAnchor={anchor ? (group.stepId ?? undefined) : undefined}
			anchor={anchor}
		>
			<Collapsible
				open={open}
				onOpenChange={onToggle}
				header={
					<HorizontalStack justify="justify-between" wrap>
						<HorizontalStack wrap>
							<HorizontalStack columns={[{ min: 0, max: STEP_REM }]}>
								<StepLabel
									identity={identity}
									stepId={group.stepId ?? ''}
									order={group.order}
									depth={group.depth}
									attempt={byAttempt ? 0 : (group.attempt ?? 0)}
									attempts={byAttempt ? 0 : group.attempts}
								/>
							</HorizontalStack>
							{byAttempt && group.attempt !== null && group.attempt > 0 ? (
								<Badge
									label={`attempt ${group.attempt}${group.attempts > 1 ? `/${group.attempts}` : ''}`}
									variant={group.attempts > 1 ? 'warning' : 'default'}
									tone="subtle"
									size="sm"
								/>
							) : null}
							{step !== undefined && isFinalAttempt ? (
								<Badge label={step.status} variant={STATUS_BADGE[step.status]} tone="subtle" size="sm" />
							) : null}
							<Text text={plural(group.entries.length, 'line')} tone="muted" size="xs" />
							{group.errors > 0 ? (
								<Badge label={plural(group.errors, 'error')} variant="danger" tone="subtle" size="sm" />
							) : null}
							{group.warnings > 0 ? (
								<Badge label={plural(group.warnings, 'warning')} variant="warning" tone="subtle" size="sm" />
							) : null}
						</HorizontalStack>
						<HorizontalStack>
							<Text
								text={
									byAttempt
										? `span ${formatSpan(attemptSpan(group))}`
										: step?.durationMs === null || step === undefined
											? ''
											: formatSpan(step.durationMs)
									}
								tone="muted"
								size="xs"
							/>
							{bar === null || hue === null ? null : (
								<SpanBar left={bar.left} width={bar.width} color={stepColor(hue)} />
							)}
						</HorizontalStack>
					</HorizontalStack>
				}
			>
				{children}
			</Collapsible>
		</SectionFrame>
	);
}
