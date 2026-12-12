import { cleanup, render, screen } from '@testing-library/react';
import { DEFAULT_DATE_SETTINGS, DateFormatProvider, createDateFormatter } from '@wadeck-app/dsl-ui';
import type { ChartProps } from '@wadeck-app/dsl-ui';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { RunBars } from './RunBars.js';

// jsdom has no layout, so the recharts plot would draw nothing: the Chart is replaced by a probe that keeps its props and
// lists its rows, so the test checks what the component GIVES the Chart (rows, series, labels, links).
const chart = vi.hoisted(() => ({ props: undefined as unknown as ChartProps }));

vi.mock('@wadeck-app/dsl-ui', async importOriginal => {
	const actual = await importOriginal<typeof import('@wadeck-app/dsl-ui')>();
	return {
		...actual,
		Chart: (props: ChartProps) => {
			chart.props = props;
			return (
				<ul aria-label="chart rows">
					{(props.data as Record<string, unknown>[]).map(row => (
						<li key={String(row['day'])} data-testid="chart-row">
							{String(row['weekday'])}
						</li>
					))}
				</ul>
			);
		},
	};
});

const TO = '/modules/flow/executions';

// Sunday 2026-10-25 at noon UTC. The bars show the seven days Monday 19 to Sunday 25 in the time zone of the settings (UTC here
// unless a test says otherwise); only the last two days have runs: the case of the screenshot (five empty days).
const NOW = Date.parse('2026-10-25T12:00:00.000Z');

function runsOf(day: string, completed: number, failed: number) {
	return [
		...Array.from({ length: completed }, () => ({ startedAt: `${day}T10:00:00.000Z`, status: 'completed' })),
		...Array.from({ length: failed }, () => ({ startedAt: `${day}T11:00:00.000Z`, status: 'failed' })),
	];
}
const RUNS = [...runsOf('2026-10-25', 13, 4), ...runsOf('2026-10-24', 20, 12)];

// Date only: the timers stay real (testing-library).
beforeEach(() => {
	vi.useFakeTimers({ toFake: ['Date'] });
	vi.setSystemTime(NOW);
});
afterEach(() => vi.useRealTimers());

const UTC = { ...DEFAULT_DATE_SETTINGS, timeZone: 'UTC' };

function show(props: Partial<Parameters<typeof RunBars>[0]> = {}, settings?: Partial<typeof DEFAULT_DATE_SETTINGS>) {
	return render(
		<DateFormatProvider formatter={createDateFormatter({ ...UTC, ...settings })}>
			<RunBars runs={RUNS} truncated={false} to={TO} {...props} />
		</DateFormatProvider>
	);
}

function labels() {
	return screen.getAllByTestId('chart-row').map(row => row.textContent);
}

function rows() {
	return chart.props.data as Record<string, unknown>[];
}

describe('RunBars weekday labels', () => {
	it('names each day with the weekday of its own date, in the style of the settings', () => {
		show();
		expect(labels()).toEqual(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']);
		cleanup();
		show({}, { weekdayStyle: 'long' });
		expect(labels()).toEqual(['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']);
	});

	it('keeps the narrow style as chosen: repeated letters are fine, each column has its ISO date as id', () => {
		show({}, { weekdayStyle: 'narrow' });
		expect(labels()).toEqual(['M', 'T', 'W', 'T', 'F', 'S', 'S']);
		expect(rows().map(row => row['day'])).toEqual([
			'2026-10-19',
			'2026-10-20',
			'2026-10-21',
			'2026-10-22',
			'2026-10-23',
			'2026-10-24',
			'2026-10-25',
		]);
	});

	it('keeps the bars in the order of the data whatever the first day of the week, in the language of the settings', () => {
		show({}, { locale: 'fr-FR', weekStart: 'sunday', weekdayStyle: 'long' });
		expect(labels()).toEqual(['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche']);
	});

	it('keeps one column per calendar day over the autumn DST change of Los Angeles (25-hour day)', () => {
		vi.setSystemTime(Date.parse('2026-11-03T12:00:00.000Z'));
		show({ runs: [] }, { timeZone: 'America/Los_Angeles', weekdayStyle: 'long' });
		expect(labels()).toEqual(['Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday', 'Monday', 'Tuesday']);
		expect(rows()[4]!['completedLabel']).toContain('Sunday 1 Nov 2026');
	});
});

describe('RunBars', () => {
	it('gives the Chart one category row per day, empty days included', () => {
		show();
		expect(screen.getAllByTestId('chart-row')).toHaveLength(7);
		expect(chart.props.xAxisKey).toBe('day');
		expect(chart.props.xAxisType).toBe('category');
		expect(chart.props.xLabelKey).toBe('weekday');
		expect(chart.props.xTickInterval).toBe('all');
		expect(chart.props.yAllowDecimals).toBe(false);
		expect(rows().map(row => [row['completed'], row['failed']])).toEqual([
			[0, 0],
			[0, 0],
			[0, 0],
			[0, 0],
			[0, 0],
			[20, 12],
			[13, 4],
		]);
	});

	it('names the chart with the totals of the days', () => {
		show();
		expect(chart.props.ariaLabel).toBe('Runs of the last 7 days: 33 completed, 16 failed');
	});

	it('titles the tooltip with the full date and notes the time zone of the settings', () => {
		show({}, { timeZone: 'America/Los_Angeles' });
		expect(chart.props.tooltipTitleKey).toBe('date');
		expect(chart.props.tooltipNoteKey).toBe('timeZoneNote');
		expect(rows()[5]!['date']).toBe('Saturday 24 Oct 2026');
		expect(rows()[5]!['timeZoneNote']).toBe(
			'Days follow the time zone of your date settings (America/Los_Angeles).'
		);
	});

	it('draws completed and failed as bar series in the success and danger colours, a zero kept as a thin line', () => {
		show();
		expect(chart.props.series.map(s => [s.key, s.type, s.color, s.baseline])).toEqual([
			['completed', 'bar', 'var(--color-success)', true],
			['failed', 'bar', 'var(--color-danger)', true],
		]);
	});

	it('links each bar to the executions of its status, and none on a day without run of that status', () => {
		show();
		expect(chart.props.series.map(s => [s.hrefKey, s.labelKey])).toEqual([
			['completedHref', 'completedLabel'],
			['failedHref', 'failedLabel'],
		]);
		expect(rows()[5]!['completedHref']).toBe('/modules/flow/executions?status=completed');
		expect(rows()[5]!['failedHref']).toBe('/modules/flow/executions?status=failed');
		expect(rows()[0]!['completedHref']).toBe('');
		expect(rows()[0]!['failedHref']).toBe('');
		show({ runs: runsOf('2026-10-25', 2, 0) });
		expect(rows()[6]!['failedHref']).toBe('');
	});

	it('names each bar with its status, count and full date', () => {
		show();
		expect(rows()[5]!['failedLabel']).toBe('Show the failed executions (12 on Saturday 24 Oct 2026)');
		expect(rows()[6]!['completedLabel']).toBe('Show the completed executions (13 on Sunday 25 Oct 2026)');
	});

	it('writes the date of the names in ISO form when the settings ask for the iso preset', () => {
		show({}, { preset: 'iso' });
		expect(rows()[5]!['failedLabel']).toBe('Show the failed executions (12 on Saturday 2026-10-24)');
	});

	it('puts a run on the day it started in the time zone of the settings, not on its UTC day', () => {
		const lateRuns = [
			{ startedAt: '2026-10-24T09:59:59.000Z', status: 'completed' },
			{ startedAt: '2026-10-24T10:00:00.000Z', status: 'failed' },
		];
		// Pacific/Kiritimati is UTC+14: it is already Monday 26 there, and 10:00Z is the midnight that starts Sunday 25.
		show({ runs: lateRuns }, { timeZone: 'Pacific/Kiritimati' });
		expect(labels()).toEqual(['Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun', 'Mon']);
		expect(rows().map(row => [row['completed'], row['failed']])).toEqual([
			[0, 0],
			[0, 0],
			[0, 0],
			[0, 0],
			[1, 0],
			[0, 1],
			[0, 0],
		]);
		cleanup();
		// The same two runs in UTC both belong to Saturday 24.
		show({ runs: lateRuns }, { timeZone: 'UTC' });
		expect([rows()[5]!['completed'], rows()[5]!['failed']]).toEqual([1, 1]);
	});

	it('puts a run of the evening of the day before in America/Los_Angeles (PDT, UTC-7)', () => {
		show(
			{ runs: [{ startedAt: '2026-10-25T06:59:00.000Z', status: 'failed' }] },
			{ timeZone: 'America/Los_Angeles' }
		);
		expect([rows()[5]!['failed'], rows()[6]!['failed']]).toEqual([1, 0]);
	});

	it('shows no note when the list is complete, and a note with the count when the source cut it', () => {
		show();
		expect(screen.queryByRole('status')).toBeNull();
		cleanup();
		show({ truncated: true });
		expect(screen.getByRole('status').textContent).toBe(
			`Only the newest ${RUNS.length} runs are counted: the oldest days may show fewer.`
		);
	});

	it('renders an error naming the cause for bad days and a bad page', () => {
		const second = show({ runs: 'x' });
		expect(screen.getByRole('alert').textContent).toMatch(/runs must be a list/);
		second.unmount();
		show({ to: undefined });
		expect(screen.getByRole('alert').textContent).toMatch(/flow:RunBars to must be an app path/);
		cleanup();
		show({ truncated: undefined });
		expect(screen.getByRole('alert').textContent).toMatch(/truncated must be true or false/);
		cleanup();
		show({ runs: [{ startedAt: 'x', status: 'completed' }] });
		expect(screen.getByRole('alert').textContent).toMatch(/run 0 startedAt/);
	});
});
