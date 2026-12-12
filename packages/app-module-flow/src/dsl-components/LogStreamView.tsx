import { Fragment, useId, useMemo, useState } from 'react';

import { ButtonAction, Card, HorizontalStack, Text, VerticalStack } from '@wadeck-app/dsl-ui';

import { LogGroupSection } from './LogGroupSection.js';
import { LogLine } from './LogLine.js';
import { type LogStreamChoices, type TimeMode, useLogStreamChoices } from './LogStreamChoices.js';
import { type LogGroup, type StreamItem, foldQuietRuns, groupEntries, ownerOf } from './LogStreamModel.js';
import type { LogStreamEntry, LogStreamStep } from './LogStreamProps.js';
import { QuietRunFold } from './QuietRunFold.js';
import { StepChips } from './StepChips.js';
import { displayStepName } from './StepNames.js';
import { StepRail } from './StepRail.js';
import { useUrlLogFilter } from './UrlLogFilter.js';

// Tracks of the lines area: a 16rem step index rail then the text, or the text alone.
const TEXT_ONLY_COLUMN = { min: 0, max: 1, unit: 'fr' as const };
const WITH_RAIL_COLUMNS = [{ min: 16, max: 16 }, TEXT_ONLY_COLUMN];
const TEXT_ONLY_COLUMNS = [TEXT_ONLY_COLUMN];
const SECTIONS_CAPTION =
	'Sections follow the execution order of the steps; the lines of this page stay chronological inside.';

const TIME_CAPTION: Record<TimeMode, string> = {
	absolute: 'Time column: clock time of each line.',
	offset: 'Time column: time since the run started.',
	delta: 'Time column: time since the previous line of this page.',
};

function toggled<T>(set: ReadonlySet<T>, value: T): Set<T> {
	const next = new Set(set);
	if (!next.delete(value)) {
		next.add(value);
	}
	return next;
}

function setOf<T>(values: Iterable<T>, without?: (value: T) => boolean): Set<T> {
	return new Set([...values].filter(value => without === undefined || !without(value)));
}

export interface LogStreamViewProps {
	entries: LogStreamEntry[];
	steps: LogStreamStep[];
	runDurationMs: number;
	emptyMessage: string;
}

export function LogStreamView({ entries, steps, runDurationMs, emptyMessage }: LogStreamViewProps) {
	const choices: LogStreamChoices = useLogStreamChoices();
	const filter = useUrlLogFilter();
	// The root is found again by its id: the stacks of dsl-ui forward no ref.
	const rootId = useId();
	// Keyed by the id of the line, not by its place: the entries are parsed anew on every draw and a filter moves the lines.
	const [openPanels, setOpenPanels] = useState<ReadonlySet<string>>(new Set());
	const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
	const [unfolded, setUnfolded] = useState<ReadonlySet<string>>(new Set());

	const indexOf = new Map(entries.map((entry, index) => [entry, index]));
	const groups = useMemo(() => groupEntries(entries, choices.grouping), [entries, choices.grouping]);
	const stepById = useMemo(() => new Map(steps.map(step => [step.stepId, step])), [steps]);
	const grouped = choices.grouping !== 'flat';
	// The first section (grouped) or line (flat) of each step is where the index scrolls to.
	const anchorKeys = useMemo(() => {
		const seen = new Set<string>();
		const keys = new Set<string>();
		for (const group of groups) {
			if (group.stepId !== null && !seen.has(group.stepId)) {
				seen.add(group.stepId);
				keys.add(group.key);
			}
		}
		return keys;
	}, [groups]);
	const firstLineOfStep = useMemo(() => {
		const seen = new Set<string>();
		const first = new Set<number>();
		entries.forEach((entry, index) => {
			if (!seen.has(ownerOf(entry))) {
				seen.add(ownerOf(entry));
				first.add(index);
			}
		});
		return first;
	}, [entries]);
	const onPage = useMemo(() => new Set(entries.map(ownerOf)), [entries]);

	const selectStep = (stepId: string): void => {
		const target = [...(document.getElementById(rootId)?.querySelectorAll('[data-log-step]') ?? [])].find(
			element => element.getAttribute('data-log-step') === stepId
		);
		if (target === undefined) {
			filter.setStep(stepId);
			return;
		}
		setCollapsed(current =>
			setOf(current, key => groups.some(group => group.key === key && group.stepId === stepId))
		);
		target.scrollIntoView({ behavior: 'smooth', block: 'start' });
	};

	const renderLine = (entry: LogStreamEntry, showStep: boolean) => {
		const index = indexOf.get(entry)!;
		return (
			<LogLine
				key={`line:${index}`}
				entry={entry}
				identity={choices.identity}
				time={choices.time}
				density={choices.density}
				showStep={showStep}
				open={openPanels.has(entry.id)}
				onToggle={() => setOpenPanels(current => toggled(current, entry.id))}
				anchor={!grouped && firstLineOfStep.has(index)}
			/>
		);
	};

	const renderItems = (group: LogGroup, items: StreamItem[], showStep: boolean) =>
		items.map(item => {
			if (item.kind === 'line') {
				return renderLine(item.entry, showStep);
			}
			const key = `${group.key}:${item.index}`;
			const stepName = displayStepName(ownerOf(item.entries[0]!));
			const label = `${item.entries.length} quiet lines of ${stepName}`;
			const isOpen = unfolded.has(key);
			return (
				<Fragment key={key}>
					<QuietRunFold
						label={label}
						open={isOpen}
						onToggle={() => setUnfolded(current => toggled(current, key))}
					/>
					{isOpen ? item.entries.map(entry => renderLine(entry, showStep)) : null}
				</Fragment>
			);
		});

	const itemsOf = (group: LogGroup): StreamItem[] =>
		choices.density === 'folded'
			? foldQuietRuns(group.entries)
			: group.entries.map(entry => ({ kind: 'line', index: indexOf.get(entry)!, entry }));

	const list = (group: LogGroup, showStep: boolean) => (
		<VerticalStack as="ol" ariaLabel="Log lines" divided gap="gap-0">
			{renderItems(group, itemsOf(group), showStep)}
		</VerticalStack>
	);

	const body =
		groups.length === 0 ? (
			<Text tone="muted" size="sm" text={emptyMessage} />
		) : grouped ? (
			<VerticalStack gap="gap-2">
				<HorizontalStack justify="justify-between" gap="gap-2">
					<Text tone="muted" size="xs" text={SECTIONS_CAPTION} />
					<HorizontalStack gap="gap-1">
						<ButtonAction
							label="Collapse all"
							variant="secondary"
							size="sm"
							onClick={() => setCollapsed(new Set(groups.map(group => group.key)))}
						/>
						<ButtonAction
							label="Expand all"
							variant="secondary"
							size="sm"
							onClick={() => setCollapsed(new Set())}
						/>
					</HorizontalStack>
				</HorizontalStack>
				{groups.map(group => (
					<LogGroupSection
						key={group.key}
						group={group}
						step={group.stepId === null ? undefined : stepById.get(group.stepId)}
						identity={choices.identity}
						byAttempt={choices.grouping === 'attempt'}
						runDurationMs={runDurationMs}
						open={!collapsed.has(group.key)}
						onToggle={() => setCollapsed(current => toggled(current, group.key))}
						anchor={anchorKeys.has(group.key)}
					>
						{list(group, false)}
					</LogGroupSection>
				))}
			</VerticalStack>
		) : (
			<Card padding="none" shadow={false}>
				{list(groups[0]!, true)}
			</Card>
		);

	return (
		<VerticalStack id={rootId} gap="gap-0">
			{choices.navigation === 'chips' ? <StepChips steps={steps} filter={filter} /> : null}
			<HorizontalStack
				gap="gap-3"
				align="items-start"
				columns={choices.navigation === 'rail' ? WITH_RAIL_COLUMNS : TEXT_ONLY_COLUMNS}
			>
				{choices.navigation === 'rail' ? (
					<StepRail
						steps={steps}
						runDurationMs={runDurationMs}
						activeStep={filter.step}
						onPage={onPage}
						onSelect={selectStep}
					/>
				) : null}
				<VerticalStack gap="gap-1">
					<Text tone="muted" size="xs" text={TIME_CAPTION[choices.time]} />
					{body}
				</VerticalStack>
			</HorizontalStack>
		</VerticalStack>
	);
}
