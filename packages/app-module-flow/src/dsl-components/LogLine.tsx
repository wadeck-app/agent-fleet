import { Badge, type DateFormatter, Markdown, useDateFormat } from '@wadeck-app/dsl-ui';

import type { Density, Identity, TimeMode } from './LogStreamChoices.js';
import { formatSigned, ownerOf, stepColor, stepHue } from './LogStreamModel.js';
import { type LogLevel, type LogStreamEntry, RUN_EVENTS_STEP } from './LogStreamProps.js';
import { StepLabel } from './StepLabel.js';
import { IndentedPanel } from './forks/IndentedPanel.js';
import { LevelCode } from './forks/LevelCode.js';
import { LevelSlot } from './forks/LevelSlot.js';
import { LineDisclosure } from './forks/LineDisclosure.js';
import { LogRow } from './forks/LogRow.js';
import { LogRowLine } from './forks/LogRowLine.js';
import { LogTime } from './forks/LogTime.js';
import { MessageText } from './forks/MessageText.js';
import { StepSlot } from './forks/StepSlot.js';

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
			<LogRowLine>
				<LineDisclosure expandable={entry.expandable} open={open} onToggle={onToggle} />
				<LogTime dateTime={entry.timestamp} title={dates.exact(entry.timestamp)} wide={time === 'absolute'}>
					{timeText(entry, time, dates)}
				</LogTime>
				<LevelSlot compact={compact}>
					{compact ? (
						<LevelCode level={entry.level} text={level.text} />
					) : (
						<Badge label={entry.level} variant={LEVEL_BADGE[entry.level]} tone="subtle" size="sm" />
					)}
				</LevelSlot>
				{showStep ? (
					<StepSlot>
						<StepLabel
							identity={identity}
							stepId={ownerOf(entry)}
							event={isStepEvent}
							order={entry.stepOrder}
							depth={entry.stepDepth}
							attempt={entry.attempt}
							attempts={entry.attempts}
						/>
					</StepSlot>
				) : null}
				<MessageText truncate={compact} muted={isRunEvent} title={entry.preview}>
					{entry.preview}
				</MessageText>
			</LogRowLine>
			{open ? (
				<IndentedPanel>
					<Markdown text={entry.markdown} maxHeight="30rem" maxChars={MARKDOWN_MAX_CHARS} />
				</IndentedPanel>
			) : null}
		</LogRow>
	);
}
