import { Banner, Chart, type ChartSeriesConfig, type DateFormatter, Text, useDateFormat } from '@wadeck-app/dsl-ui';

import { type RunBarsDay, bucketRunsByDay } from './RunBarsDays.js';
import { type RunBarsProps, barLink, parseRunBarsRuns, parseRunBarsTruncated } from './RunBarsProps.js';

function refusal(children: string) {
	return <Banner variant="danger">{children}</Banner>;
}

type NameStyle = 'narrow' | 'short' | 'long';

// The Chart draws a count axis in a box of this height (pixels).
const CHART_HEIGHT = 180;

// A bar is a link to the executions page filtered on its status; a zero keeps its column as a thin line.
const SERIES: ChartSeriesConfig[] = [
	{
		key: 'completed',
		name: 'Completed',
		type: 'bar',
		yAxisId: 'left',
		color: 'var(--color-success)',
		hrefKey: 'completedHref',
		labelKey: 'completedLabel',
		baseline: true,
	},
	{
		key: 'failed',
		name: 'Failed',
		type: 'bar',
		yAxisId: 'left',
		color: 'var(--color-danger)',
		hrefKey: 'failedHref',
		labelKey: 'failedLabel',
		baseline: true,
	},
];

/** The weekday name of an instant in the given style, found by its place in the user's week. */
function weekdayLabel(dates: DateFormatter, instant: Date, style: NameStyle): string {
	const long = dates.intl({ weekday: 'long' }).format(instant);
	const index = dates.weekdays('long').indexOf(long);
	if (index < 0) {
		throw new Error(
			`flow:RunBars cannot name the weekday "${long}" of ${instant.toISOString()} for the locale ${dates.locale}: it is not one of ${dates.weekdays('long').join(', ')}.`
		);
	}
	return dates.weekdays(style)[index]!;
}

/** The style the user chose, read back from the formatter (it exposes the names, not the setting). */
function requestedStyle(dates: DateFormatter): NameStyle {
	const chosen = dates.weekdays().join('|');
	if (chosen === dates.weekdays('long').join('|')) {
		return 'long';
	}
	return chosen === dates.weekdays('short').join('|') ? 'short' : 'narrow';
}

/**
 * The labels of the week in the user's style, widened (narrow -> short -> long) until the seven are distinct: the Chart
 * merges the columns of equal category values, and a narrow style repeats letters (T, T, S, S).
 */
function distinctLabels(dates: DateFormatter, days: readonly RunBarsDay[]): string[] {
	const order: NameStyle[] = ['narrow', 'short', 'long'];
	const requested = requestedStyle(dates);
	for (const style of order.slice(order.indexOf(requested))) {
		const labels = days.map(day => weekdayLabel(dates, day.noon, style));
		if (new Set(labels).size === labels.length) {
			return labels;
		}
	}
	throw new Error(
		`flow:RunBars cannot give the ${days.length} days distinct weekday names for the locale ${dates.locale}.`
	);
}

/**
 * The runs of the last days of the dashboard card: a dsl-ui Chart with a green bar (completed) and a red bar (failed) per
 * day, the weekday under it (the user's style, widened only when it would repeat a label). A day without run keeps its
 * column and draws a thin line in the colour of the bar. A bar is a link to the executions page filtered on its status
 * (the page has no date filter: it lists every run of that status); its name carries the full date and the count.
 * The server sends the finished runs of the last 8 days (start time and status only); the days are the calendar days of the
 * time zone of the date settings (`useDateFormat().timeZone`), and each day is read at the noon of that zone. When the
 * source cut the list (`truncated`), a note says that the oldest days may show fewer runs.
 *
 * Props are closed (runs, truncated, to): anything else is refused by the registry entry (index.ts), so nobody restyles it.
 *
 * @registryCategory composite
 */
export function RunBars({ runs, truncated, to }: RunBarsProps) {
	const dates = useDateFormat();
	let parsed: RunBarsDay[];
	let cut: boolean;
	let runCount: number;
	let labels: string[];
	try {
		cut = parseRunBarsTruncated(truncated);
		const finished = parseRunBarsRuns(runs);
		runCount = finished.length;
		parsed = bucketRunsByDay(finished, Date.now(), dates);
		labels = distinctLabels(dates, parsed);
		// Checked before drawing: a bad page is a message, not a bar that leads nowhere.
		barLink(to, 'completed');
	} catch (err) {
		return refusal((err as Error).message);
	}
	const rows = parsed.map((day, index) => {
		const date = `${dates.intl({ weekday: 'long' }).format(day.noon)} ${dates.format(day.noon, 'medium', 'date')}`;
		const name = (status: 'completed' | 'failed', count: number) =>
			`Show the ${status} executions (${count} on ${date})`;
		return {
			day: labels[index]!,
			completed: day.completed,
			failed: day.failed,
			// No link on a day without run of that status: the Chart draws the thin line only.
			completedHref: day.completed === 0 ? '' : barLink(to, 'completed'),
			failedHref: day.failed === 0 ? '' : barLink(to, 'failed'),
			completedLabel: name('completed', day.completed),
			failedLabel: name('failed', day.failed),
		};
	});
	return (
		<>
			<Chart
				data={rows}
				xAxisKey="day"
				xAxisType="category"
				yFormat="number"
				height={CHART_HEIGHT}
				series={SERIES}
			/>
			{cut ? (
				<Text
					tone="muted"
					size="xs"
					live
					text={`Only the newest ${runCount} runs are counted: the oldest days may show fewer.`}
				/>
			) : null}
		</>
	);
}
