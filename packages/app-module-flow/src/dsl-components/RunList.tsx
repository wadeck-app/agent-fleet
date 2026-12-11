import { Banner, Card, Text, VerticalStack } from '@wadeck-app/dsl-ui';

import { type RunListProps, parseRunListRows, runLink, runStatusVariant } from './RunListProps.js';
import { RunListRow } from './RunListRow.js';

function refusal(children: string) {
	return <Banner variant="danger">{children}</Banner>;
}

/**
 * The latest runs of the dashboard card, one line per run: status badge, flow name, start time. The name takes the room
 * the badge and the time leave and ends with an ellipsis only when it does not fit (a table cannot do it: its columns
 * never shrink under their content, so the card scrolled sideways). Nothing here scrolls horizontally.
 *
 * Local stand-in for a dsl-ui list node: when one ships, change `$type: flow:RunList` in the view and delete this
 * component. Props are closed (runs, to, emptyMessage): anything else is refused by the registry entry (index.ts), so nobody restyles it.
 *
 * @registryCategory composite
 */
export function RunList({ runs, to, emptyMessage }: RunListProps) {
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
		return <Text tone="muted" size="sm" text={emptyMessage} />;
	}
	return (
		<Card padding="none" shadow={false}>
			<VerticalStack as="ul" divided gap="gap-0">
				{rows.map(row => (
					<RunListRow key={row.executionId} row={row} to={runLink(to, row.executionId)} />
				))}
			</VerticalStack>
		</Card>
	);
}
