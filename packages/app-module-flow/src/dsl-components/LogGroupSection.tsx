import { type ReactNode, useId } from 'react';

import { Card, Collapsible, VerticalStack } from '@wadeck-app/dsl-ui';

import { LogGroupHeader } from './LogGroupHeader.js';
import type { Identity } from './LogStreamChoices.js';
import type { LogGroup } from './LogStreamModel.js';
import type { LogStreamStep } from './LogStreamProps.js';
import { displayStepName } from './StepNames.js';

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
	const sectionId = useId();
	return (
		<Card padding="none" shadow={false}>
			<VerticalStack as="section" ariaLabel={sectionName(group, byAttempt)} gap="gap-0">
				<Collapsible
					id={sectionId}
					data-log-step={anchor ? (group.stepId ?? undefined) : undefined}
					padding="none"
					open={open}
					onOpenChange={onToggle}
					header={
						<LogGroupHeader
							group={group}
							step={step}
							identity={identity}
							byAttempt={byAttempt}
							runDurationMs={runDurationMs}
						/>
					}
				>
					{children}
				</Collapsible>
			</VerticalStack>
		</Card>
	);
}
