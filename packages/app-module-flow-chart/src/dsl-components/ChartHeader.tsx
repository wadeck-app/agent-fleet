import type { ReactNode } from 'react';

import { HorizontalStack, PageHeader, Text, Tooltip, VerticalStack } from '@wadeck-app/dsl-ui';

/** The header of a chart: the flow id (the file as tooltip), a muted line about its steps, and the run mode with its badge. */
export function ChartHeader({
	title,
	titleHint,
	alias,
	summary,
	note,
	modeTitle,
	modeBadge,
	modeHint,
}: {
	title: string;
	/** Tooltip of the title. */
	titleHint: string;
	/** Name shown before the summary; undefined when it equals the title. */
	alias: string | undefined;
	summary: string;
	note: string | undefined;
	modeTitle: string;
	modeBadge: ReactNode;
	modeHint: string;
}) {
	const details = [alias, summary, note].filter((part): part is string => part !== undefined).join(' - ');
	return (
		<HorizontalStack
			as="section"
			ariaLabel="Chart header"
			wrap
			justify="justify-between"
			align="items-center"
			gap="gap-3"
		>
			<VerticalStack gap="gap-0.5">
				<Tooltip content={titleHint}>
					<PageHeader size="sm" title={title} />
				</Tooltip>
				<Text text={details} tone="muted" size="xs" />
			</VerticalStack>
			<VerticalStack gap="gap-0.5">
				<HorizontalStack align="items-center" gap="gap-2">
					<Text text={modeTitle} size="sm" weight="semibold" />
					{modeBadge}
				</HorizontalStack>
				<Text text={modeHint} tone="muted" size="xs" />
			</VerticalStack>
		</HorizontalStack>
	);
}
