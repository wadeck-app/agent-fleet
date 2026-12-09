import { Fragment, useMemo, useRef, useState } from 'react';

import { ButtonAction } from '@wadeck-app/dsl-ui';

import { LogGroupSection } from './LogGroupSection.js';
import { LogLine } from './LogLine.js';
import { type LogStreamChoices, type TimeMode, useLogStreamChoices } from './LogStreamChoices.js';
import { type LogGroup, type StreamItem, foldQuietRuns, groupEntries, ownerOf } from './LogStreamModel.js';
import type { LogStreamEntry, LogStreamStep } from './LogStreamProps.js';
import { StepChips } from './StepChips.js';
import { displayStepName } from './StepNames.js';
import { StepRail } from './StepRail.js';
import { useUrlLogFilter } from './UrlLogFilter.js';
import { BorderedFrame } from './forks/BorderedFrame.js';
import { EmptyLogNotice } from './forks/EmptyLogNotice.js';
import { FoldRow } from './forks/FoldRow.js';
import { LogLineList } from './forks/LogLineList.js';
import { LogMainColumn } from './forks/LogMainColumn.js';
import { LogNavLayout } from './forks/LogNavLayout.js';
import { LogStreamRoot } from './forks/LogStreamRoot.js';
import { SectionsLayout } from './forks/SectionsLayout.js';
import { SectionsToolbar } from './forks/SectionsToolbar.js';
import { TimeCaption } from './forks/TimeCaption.js';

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
	const root = useRef<HTMLDivElement>(null);
	// Keyed by the place of the line in the page: the entries are parsed anew whenever the page is drawn again.
	const [openPanels, setOpenPanels] = useState<ReadonlySet<number>>(new Set());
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
		const target = [...(root.current?.querySelectorAll('[data-log-step]') ?? [])].find(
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
				open={openPanels.has(index)}
				onToggle={() => setOpenPanels(current => toggled(current, index))}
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
					<FoldRow
						open={isOpen}
						ariaLabel={`${isOpen ? 'Fold' : 'Show'} ${label}`}
						onToggle={() => setUnfolded(current => toggled(current, key))}
					>
						{isOpen ? `fold ${label}` : `${label} (click to show)`}
					</FoldRow>
					{isOpen ? item.entries.map(entry => renderLine(entry, showStep)) : null}
				</Fragment>
			);
		});

	const itemsOf = (group: LogGroup): StreamItem[] =>
		choices.density === 'folded'
			? foldQuietRuns(group.entries)
			: group.entries.map(entry => ({ kind: 'line', index: indexOf.get(entry)!, entry }));

	const list = (group: LogGroup, showStep: boolean) => (
		<LogLineList>{renderItems(group, itemsOf(group), showStep)}</LogLineList>
	);

	const body =
		groups.length === 0 ? (
			<EmptyLogNotice>{emptyMessage}</EmptyLogNotice>
		) : grouped ? (
			<SectionsLayout>
				<SectionsToolbar caption={SECTIONS_CAPTION}>
					<>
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
					</>
				</SectionsToolbar>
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
			</SectionsLayout>
		) : (
			<BorderedFrame>{list(groups[0]!, true)}</BorderedFrame>
		);

	return (
		<LogStreamRoot rootRef={root}>
			{choices.navigation === 'chips' ? <StepChips steps={steps} filter={filter} /> : null}
			<LogNavLayout>
				{choices.navigation === 'rail' ? (
					<StepRail
						steps={steps}
						runDurationMs={runDurationMs}
						activeStep={filter.step}
						onPage={onPage}
						onSelect={selectStep}
					/>
				) : null}
				<LogMainColumn>
					<TimeCaption>{TIME_CAPTION[choices.time]}</TimeCaption>
					{body}
				</LogMainColumn>
			</LogNavLayout>
		</LogStreamRoot>
	);
}
