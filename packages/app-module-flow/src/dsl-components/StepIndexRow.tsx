import { HorizontalStack, Icon, ListRow, Text, Tooltip, VerticalStack } from '@wadeck-app/dsl-ui';

import type { SpanBar } from './LogStreamModel.js';
import type { LogStepStatus } from './LogStreamProps.js';
import { StepSpanBar } from './StepSpanBar.js';

// @formatter:off
const STATUS_ICON: Record<
	LogStepStatus,
	{ name: string; tone: 'muted' | 'warning' | 'info' | 'success' | 'danger'; spin?: boolean }
> = {
	pending: { name: 'clock', tone: 'muted' },
	queued: { name: 'clock', tone: 'muted' },
	're-queued': { name: 'rotate-ccw', tone: 'warning' },
	unknown: { name: 'circle-help', tone: 'muted' },
	running: { name: 'loader-circle', tone: 'info', spin: true },
	completed: { name: 'circle-check', tone: 'success' },
	skipped: { name: 'circle-off', tone: 'muted' },
	failed: { name: 'circle-x', tone: 'danger' },
};
// The indent steps of a stack (ml-3 is 0.75rem, one tree level); a tree deeper than two levels stays at the deepest step.
const DEPTH_INDENT = [undefined, 3, 6, 8] as const;
// @formatter:on

export interface StepIndexRowProps {
	ariaLabel: string;
	active: boolean;
	/** False when the step has no line on the page: the name is muted. */
	here: boolean;
	title: string;
	onSelect: () => void;
	status: LogStepStatus;
	depth: number;
	/** The execution number shown as `#n`; null: none. */
	order: number | null;
	name: string;
	lineCount: number;
	/** The bar placing the step on the time line (percent of the run) and the step hue; null: no bar. */
	bar: { span: SpanBar; hue: number } | null;
	/** The formatted duration; null: none. */
	duration: string | null;
}

/** One row of the step index: a ListRow with the status, the order, the name, the line count, the time bar and the duration. */
export function StepIndexRow({
	ariaLabel,
	active,
	here,
	title,
	onSelect,
	status,
	depth,
	order,
	name,
	lineCount,
	bar,
	duration,
}: StepIndexRowProps) {
	const icon = STATUS_ICON[status];
	return (
		// The Tooltip repeats what the row does; the row is already named by its aria-label, so it is not read twice.
		<Tooltip content={title} describe={false}>
			<ListRow ariaLabel={ariaLabel} current={active} onClick={onSelect}>
				<VerticalStack gap="gap-1" indent={DEPTH_INDENT[Math.min(depth, DEPTH_INDENT.length - 1)]}>
					<HorizontalStack gap="gap-1.5" itemSizes={['auto', 'auto', 'flex', 'auto']}>
						<Icon name={icon.name} tone={icon.tone} spin={icon.spin} size="xs" />
						<Text mono tone="muted" size="xs" text={order === null ? '' : `#${order}`} />
						<Text mono truncate size="xs" tone={here ? 'default' : 'muted'} text={name} />
						<Text tone="muted" size="xs" text={String(lineCount)} />
					</HorizontalStack>
					{bar === null ? null : <StepSpanBar bar={bar.span} hue={bar.hue} />}
					{duration === null ? null : <Text tone="muted" size="xs" text={duration} />}
				</VerticalStack>
			</ListRow>
		</Tooltip>
	);
}
