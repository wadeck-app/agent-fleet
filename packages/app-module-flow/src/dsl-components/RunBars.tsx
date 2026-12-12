import { Banner, Chart, type ChartSeriesConfig, type DateFormatter, Text, useDateFormat } from '@wadeck-app/dsl-ui';

import { type RunBarsDay, bucketRunsByDay } from './RunBarsDays.js';
import { type RunBarsProps, barLink, parseRunBarsRuns, parseRunBarsTruncated } from './RunBarsProps.js';

function refusal(children: string) {
	return <Banner variant="danger">{children}</Banner>;
}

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

/** The weekday name of an instant in the style of the date settings, found by its place in the user's week. */
function weekdayLabel(dates: DateFormatter, instant: Date): string {
	const long = dates.intl({ weekday: 'long' }).format(instant);
	const index = dates.weekdays('long').indexOf(long);
	if (index < 0) {
		throw new Error(
			`flow:RunBars cannot name the weekday "${long}" of ${instant.toISOString()} for the locale ${dates.locale}: it is not one of ${dates.weekdays('long').join(', ')}.`
		);
	}
	// weekdays() without argument follows the style of the date settings.
	return dates.weekdays()[index]!;
}

/**
 * The runs of the last days of the dashboard card: a dsl-ui Chart with a green bar (completed) and a red bar (failed) per
 * day, the weekday under it (the user's style; repeated letters are fine, the column is told apart by its ISO date). A day without run keeps its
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
	try {
		cut = parseRunBarsTruncated(truncated);
		const finished = parseRunBarsRuns(runs);
		runCount = finished.length;
		parsed = bucketRunsByDay(finished, Date.now(), dates);
		// Checked before drawing: a bad page is a message, not a bar that leads nowhere.
		barLink(to, 'completed');
	} catch (err) {
		return refusal((err as Error).message);
	}
	const totalCompleted = parsed.reduce((sum, day) => sum + day.completed, 0);
	const totalFailed = parsed.reduce((sum, day) => sum + day.failed, 0);
	const timeZoneNote = `Days follow the time zone of your date settings (${dates.timeZone}).`;
	const rows = parsed.map(day => {
		const date = `${dates.intl({ weekday: 'long' }).format(day.noon)} ${dates.format(day.noon, 'medium', 'date')}`;
		const name = (status: 'completed' | 'failed', count: number) =>
			`Show the ${status} executions (${count} on ${date})`;
		return {
			// The unique column id; the tick text is `weekday`.
			day: day.date,
			weekday: weekdayLabel(dates, day.noon),
			date,
			timeZoneNote,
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
				xLabelKey="weekday"
				tooltipTitleKey="date"
				tooltipNoteKey="timeZoneNote"
				xAxisType="category"
				xTickInterval="all"
				yAllowDecimals={false}
				ariaLabel={`Runs of the last ${parsed.length} days: ${totalCompleted} completed, ${totalFailed} failed`}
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
