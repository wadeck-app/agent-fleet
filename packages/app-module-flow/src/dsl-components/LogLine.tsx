import {
	Badge,
	type DateFormatter,
	HorizontalStack,
	IconButton,
	Markdown,
	Text,
	useDateFormat,
} from '@wadeck-app/dsl-ui';

import type { Density, Identity, TimeMode } from './LogStreamChoices.js';
import { formatSigned, ownerOf, stepColor, stepHue } from './LogStreamModel.js';
import { type LogLevel, type LogStreamEntry, RUN_EVENTS_STEP } from './LogStreamProps.js';
import { StepLabel } from './StepLabel.js';
import { IndentedPanel } from './forks/IndentedPanel.js';
import { LevelCode } from './forks/LevelCode.js';
import { LogRow } from './forks/LogRow.js';
import { LogTime } from './forks/LogTime.js';

// A prompt can be hundreds of KB: only the first characters are rendered until the reader asks for the rest.
const MARKDOWN_MAX_CHARS = 20_000;

const LEVEL_BADGE: Record<LogLevel, 'default' | 'info' | 'warning' | 'danger'> = {
	debug: 'default',
	info: 'info',
	warning: 'warning',
	error: 'danger',
};
// @formatter:off
const LEVEL_CODE: Record<LogLevel, { text: string }> = {
	debug: { text: 'DBG' },
	info: { text: 'INF' },
	warning: { text: 'WRN' },
	error: { text: 'ERR' },
};
// @formatter:on

// Widths of the cells of a line, in rem. The time cell (LogTime) is 5rem, or 7rem for a clock with milliseconds.
const DISCLOSURE_REM = 1.375;
const TIME_REM = 5;
const TIME_WIDE_REM = 7;
const LEVEL_COMPACT_REM = 2;
const LEVEL_REM = 4;
const STEP_REM = 14;

/** The tracks of one line, in the order of its cells: disclosure, time, level, step (unless the section names it), message. */
function lineColumns(compact: boolean, wide: boolean, showStep: boolean) {
	return [
		{ min: DISCLOSURE_REM, max: DISCLOSURE_REM },
		{ min: wide ? TIME_WIDE_REM : TIME_REM, max: wide ? TIME_WIDE_REM : TIME_REM },
		{ min: compact ? LEVEL_COMPACT_REM : LEVEL_REM, max: compact ? LEVEL_COMPACT_REM : LEVEL_REM },
		...(showStep ? [{ min: 0, max: STEP_REM }] : []),
		{ min: 0, max: 1, unit: 'fr' as const },
	];
}

const CLOCK_FIELDS: Intl.DateTimeFormatOptions = {
	hour: '2-digit',
	minute: '2-digit',
	second: '2-digit',
	fractionalSecondDigits: 3,
};

/** Time cell text for the chosen mode; the first line of a page has no previous line. */
function timeText(entry: LogStreamEntry, mode: TimeMode, dates: DateFormatter): string {
	switch (mode) {
		case 'absolute':
			// Clock to the millisecond, in the zone and the 12h/24h clock of the user's date settings.
			return dates.intl(CLOCK_FIELDS).format(new Date(entry.timestamp));
		case 'offset':
			return formatSigned(entry.offsetMs);
		case 'delta':
			return entry.deltaMs === null ? '-' : formatSigned(entry.deltaMs);
		default:
			throw new Error(`Unknown time mode "${String(mode)}": expected absolute, offset or delta.`);
	}
}

export interface LogLineProps {
	entry: LogStreamEntry;
	identity: Identity;
	time: TimeMode;
	density: Density;
	/** False inside a section whose header already names the step. */
	showStep: boolean;
	open: boolean;
	onToggle: () => void;
	/** Marks the line as the place to scroll to for its step (flat list only). */
	anchor: boolean;
}

/** One log line: time, level, step (unless the section names it) and message, with an optional markdown panel. */
export function LogLine({ entry, identity, time, density, showStep, open, onToggle, anchor }: LogLineProps) {
	const dates = useDateFormat();
	const compact = density !== 'comfortable';
	const hue = stepHue(entry.stepOrder);
	const isRunEvent = entry.stepId === RUN_EVENTS_STEP;
	const isStepEvent = isRunEvent && entry.subjectStepId !== null;
	const stripe = identity === 'stripe' && hue !== null;
	const level = LEVEL_CODE[entry.level];
	return (
		<LogRow
			level={entry.level}
			stepAnchor={anchor ? ownerOf(entry) : undefined}
			anchor={anchor}
			compact={compact}
			stripeColor={stripe ? stepColor(hue, isStepEvent ? 0.4 : 1) : null}
		>
			<HorizontalStack
				gap="gap-2"
				align="items-start"
				columns={lineColumns(compact, time === 'absolute', showStep)}
			>
				{entry.expandable ? (
					<IconButton
						icon={open ? 'chevron-down' : 'chevron-right'}
						aria-label={open ? 'Hide the whole message' : 'Show the whole message'}
						aria-expanded={open}
						size="icon-xs"
						tooltip={false}
						onClick={onToggle}
					/>
				) : (
					// An empty cell keeps the columns of the lines that cannot expand aligned with the others.
					<Text text="" />
				)}
				<LogTime dateTime={entry.timestamp} title={dates.exact(entry.timestamp)} wide={time === 'absolute'}>
					{timeText(entry, time, dates)}
				</LogTime>
				{compact ? (
					<LevelCode level={entry.level} text={level.text} />
				) : (
					<Badge label={entry.level} variant={LEVEL_BADGE[entry.level]} tone="subtle" size="sm" />
				)}
				{showStep ? (
					<StepLabel
						identity={identity}
						stepId={ownerOf(entry)}
						event={isStepEvent}
						order={entry.stepOrder}
						depth={entry.stepDepth}
						attempt={entry.attempt}
						attempts={entry.attempts}
					/>
				) : null}
				<Text
					mono
					tone={isRunEvent ? 'muted' : 'default'}
					truncate={compact}
					wrap={compact ? undefined : 'words'}
					text={entry.preview}
				/>
			</HorizontalStack>
			{open ? (
				<IndentedPanel>
					<Markdown text={entry.markdown} maxHeight="30rem" maxChars={MARKDOWN_MAX_CHARS} />
				</IndentedPanel>
			) : null}
		</LogRow>
	);
}
