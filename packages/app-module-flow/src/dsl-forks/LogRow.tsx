/**
 * @fork
 * @upstream LogEntryRow
 * @lacks log rows that are scroll targets: an item tinted by log level with an optional coloured left rule, with a scroll margin that clears the sticky shell bar and a data-log-step attribute; LogPane takes no per-line tone or accent
 * @considered LogPane, Card, Collapsible, Section, VerticalStack
 */
import type { ReactNode } from 'react';

import type { LogLevel } from '../commons/LogLevel.js';
import { SCROLL_TARGET_CLASS } from '../commons/ScrollTargetClass.js';

// @formatter:off
const ROW_TINT: Partial<Record<LogLevel, string>> = { error: 'bg-danger-bg', warning: 'bg-warning-bg' };
// @formatter:on

/** One log line item: tinted by `level`, denser when `compact`, with a left rule of `stripeColor` when it is not null. */
export function LogRow({
	level,
	stepAnchor,
	anchor,
	compact,
	stripeColor,
	children,
}: {
	level: LogLevel;
	/** Value of data-log-step (undefined: no attribute). */
	stepAnchor: string | undefined;
	anchor: boolean;
	compact: boolean;
	stripeColor: string | null;
	children: ReactNode;
}) {
	return (
		<li
			data-level={level}
			data-log-step={stepAnchor}
			className={`${anchor ? SCROLL_TARGET_CLASS : ''} ${ROW_TINT[level] ?? ''} ${compact ? 'py-0.5 text-xs' : 'py-1.5 text-sm'} px-2`}
			style={
				stripeColor !== null
					? {
							borderLeftStyle: 'solid',
							borderLeftWidth: '3px',
							borderLeftColor: stripeColor,
						}
					: undefined
			}
		>
			{children}
		</li>
	);
}
