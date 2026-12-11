import { DateText, Text, Tooltip, useDateFormat } from '@wadeck-app/dsl-ui';

import type { TimeMode } from './LogStreamChoices.js';
import { formatSigned } from './LogStreamModel.js';
import type { LogStreamEntry } from './LogStreamProps.js';

/** The time cell of a line for the chosen mode; the first line of a page has no previous line. The exact instant is its tooltip in every mode. */
export function LogTime({ entry, mode }: { entry: LogStreamEntry; mode: TimeMode }) {
	const dates = useDateFormat();
	switch (mode) {
		case 'absolute':
			// Clock to the millisecond, in the zone and the 12h/24h clock of the user's date settings; DateText carries the exact tooltip.
			return <DateText value={entry.timestamp} part="time" milliseconds tone="muted" />;
		case 'offset':
			return (
				<Tooltip content={dates.exact(entry.timestamp)}>
					<Text mono tabular tone="muted" text={formatSigned(entry.offsetMs)} />
				</Tooltip>
			);
		case 'delta':
			return (
				<Tooltip content={dates.exact(entry.timestamp)}>
					<Text mono tabular tone="muted" text={entry.deltaMs === null ? '-' : formatSigned(entry.deltaMs)} />
				</Tooltip>
			);
		default:
			throw new Error(`Unknown time mode "${String(mode)}": expected absolute, offset or delta.`);
	}
}
