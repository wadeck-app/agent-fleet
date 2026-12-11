/**
 * @fork
 * @upstream none
 * @lacks the content of a ListRow: a status dot, an order, a mono name, a count, a time bar placed at an offset and a duration; Progress has no offset
 * @considered ListRow, Progress, Badge, Tooltip
 */
import { ListRow, Tooltip } from '@wadeck-app/dsl-ui';

import type { LogStepStatus } from '../LogStreamProps.js';

// @formatter:off
const STATUS_DOT: Record<LogStepStatus, string> = {
	pending: 'bg-muted-bg border border-border',
	queued: 'bg-muted-bg border border-border',
	're-queued': 'bg-warning-bg border border-border',
	unknown: 'bg-muted-bg border border-border',
	running: 'bg-info-text',
	completed: 'bg-success',
	skipped: 'bg-muted-bg border border-border',
	failed: 'bg-danger',
};
// @formatter:on

export interface StepIndexRowProps {
	ariaLabel: string;
	active: boolean;
	/** False when the step has no line on the page: the row is dimmed. */
	here: boolean;
	title: string;
	onSelect: () => void;
	status: LogStepStatus;
	depth: number;
	/** The execution number shown as `#n`; null: none. */
	order: number | null;
	name: string;
	lineCount: number;
	/** The bar placing the step on the time line (percentages and a CSS colour); null: no bar. */
	bar: { left: number; width: number; color: string } | null;
	/** The formatted duration; null: none. */
	duration: string | null;
}

/** One row of the step index (a list item holding a ListRow). */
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
	return (
		<li>
			{/* The Tooltip repeats what the row does; the row is already named by its aria-label, so it is not read twice. */}
			<Tooltip content={title} describe={false} className="w-full">
				<ListRow ariaLabel={ariaLabel} current={active} onClick={onSelect}>
					<span className={`block w-full min-w-0 text-xs ${here ? '' : 'opacity-60'}`}>
						<span className="flex items-center gap-1.5" style={{ paddingLeft: `${depth * 0.75}rem` }}>
							<span className={`h-2 w-2 shrink-0 rounded-full ${STATUS_DOT[status]}`} />
							{order === null ? null : (
								<span className="shrink-0 font-mono text-muted">{`#${order}`}</span>
							)}
							<span className="min-w-0 flex-1 truncate font-mono">{name}</span>
							<span className="shrink-0 text-muted">{lineCount}</span>
						</span>
						{bar === null ? null : (
							<span className="mt-1 block h-1.5 rounded bg-muted-bg">
								<span
									className="block h-1.5 rounded"
									style={{
										marginLeft: `${bar.left}%`,
										width: `${bar.width}%`,
										backgroundColor: bar.color,
									}}
								/>
							</span>
						)}
						{duration === null ? null : <span className="block text-[10px] text-muted">{duration}</span>}
					</span>
				</ListRow>
			</Tooltip>
		</li>
	);
}
