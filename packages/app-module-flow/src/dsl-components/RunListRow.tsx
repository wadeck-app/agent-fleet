import { Badge, DateText, HorizontalStack, Text } from '@wadeck-app/dsl-ui';

import type { RunListRow as RunListRowData } from './RunListProps.js';
import { runStatusVariant } from './RunListProps.js';
import { RunRowLink } from './forks/RunRowLink.js';

/** One line of the run list: status badge, flow name (takes the room left, ellipsis when cut), start time. The whole line links to `to`. */
export function RunListRow({ row, to }: { row: RunListRowData; to: string }) {
	return (
		<RunRowLink to={to}>
			<HorizontalStack gap="gap-2" itemSizes={['auto', 'flex', 'auto']}>
				{/* The hint is the Badge tooltip; empty = no tooltip. */}
				<Badge
					label={row.statusLabel}
					variant={runStatusVariant(row.statusLabel)}
					tone="subtle"
					size="sm"
					title={row.statusHint === '' ? undefined : row.statusHint}
				/>
				<Text truncate text={row.flowId} />
				<DateText value={row.startedAt} dateStyle="short" tone="muted" size="xs" />
			</HorizontalStack>
		</RunRowLink>
	);
}
