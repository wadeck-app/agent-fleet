import { Badge, useDateFormat } from '@wadeck-app/dsl-ui';

import { RUN_LIST_KEYS, type RunListProps, parseRunListRows, runLink, runStatusVariant } from './RunListProps.js';
import { NoShrinkSlot } from './forks/NoShrinkSlot.js';
import { RefusalMessage } from './forks/RefusalMessage.js';
import { RunFlowName } from './forks/RunFlowName.js';
import { RunListEmpty } from './forks/RunListEmpty.js';
import { RunListFrame } from './forks/RunListFrame.js';
import { RunRowLink } from './forks/RunRowLink.js';
import { RunStartTime } from './forks/RunStartTime.js';

function refusal(children: string) {
	return <RefusalMessage>{children}</RefusalMessage>;
}

/**
 * The latest runs of the dashboard card, one line per run: status badge, flow name, start time. The name takes the room
 * the badge and the time leave and ends with an ellipsis only when it does not fit (a table cannot do it: its columns
 * never shrink under their content, so the card scrolled sideways). Nothing here scrolls horizontally.
 *
 * Local stand-in for a dsl-ui list node: when one ships, change `$type: flow:RunList` in the view and delete this
 * component. Props are closed (runs, to, emptyMessage): anything else renders an error, so nobody restyles it.
 */
export function RunList({ runs, to, emptyMessage, unexpectedKeys }: RunListProps) {
	const dates = useDateFormat();
	if (unexpectedKeys.length > 0) {
		return refusal(
			`flow:RunList does not accept ${unexpectedKeys.join(', ')}: its style is fixed. Keep only ${RUN_LIST_KEYS.join(', ')}.`
		);
	}
	if (typeof to !== 'string' || typeof emptyMessage !== 'string') {
		return refusal(
			`flow:RunList needs text for to and emptyMessage, got to ${JSON.stringify(to) ?? 'nothing'} and emptyMessage ${JSON.stringify(emptyMessage) ?? 'nothing'}.`
		);
	}
	let rows;
	try {
		rows = parseRunListRows(runs);
		// Checked for every row before drawing: a status the badge cannot colour is a message, not a half list.
		for (const row of rows) {
			runStatusVariant(row.statusLabel);
		}
		runLink(to, 'check');
	} catch (err) {
		return refusal((err as Error).message);
	}
	if (rows.length === 0) {
		return <RunListEmpty>{emptyMessage}</RunListEmpty>;
	}
	return (
		<RunListFrame>
			{rows.map(row => (
				<RunRowLink key={row.executionId} to={runLink(to, row.executionId)}>
					{/* A Badge has no tooltip prop: the title sits on its wrapper; empty = no title attribute. */}
					<NoShrinkSlot title={row.statusHint === '' ? undefined : row.statusHint}>
						<Badge
							label={row.statusLabel}
							variant={runStatusVariant(row.statusLabel)}
							tone="subtle"
							size="sm"
						/>
					</NoShrinkSlot>
					<RunFlowName>{row.flowId}</RunFlowName>
					{/* The start is written by the central formatter; the exact timestamp is the tooltip of the date text itself (set here, not left to DateText: the link must not hide it and the host's DateText may not add it). */}
					<RunStartTime dateTime={new Date(row.startedAt).toISOString()} title={dates.exact(row.startedAt)}>
						{dates.format(row.startedAt, 'short')}
					</RunStartTime>
				</RunRowLink>
			))}
		</RunListFrame>
	);
}
