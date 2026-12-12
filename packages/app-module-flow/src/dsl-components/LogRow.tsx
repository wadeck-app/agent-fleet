import type { ReactNode } from 'react';

import { VerticalStack } from '@wadeck-app/dsl-ui';

import type { LogLevel } from '../commons/LogLevel.js';

// Only problems are tinted: the other levels keep the plain background.
// @formatter:off
const ROW_TINT: Partial<Record<LogLevel, 'danger' | 'warning'>> = { error: 'danger', warning: 'warning' };
// @formatter:on

export interface LogRowProps {
	level: LogLevel;
	/** Value of data-log-step (undefined: no attribute). */
	stepAnchor: string | undefined;
	/** The row is a scroll target: it stops below the shell bar. */
	anchor: boolean;
	compact: boolean;
	/** Hue of the left rule (undefined: no rule). */
	ruleHue: number | undefined;
	children: ReactNode;
}

/** One log line item: tinted by `level` when it is a problem, with a left rule of `ruleHue` when there is one. */
export function LogRow({ level, stepAnchor, anchor, compact, ruleHue, children }: LogRowProps) {
	return (
		<VerticalStack
			as="li"
			tint={ROW_TINT[level]}
			ruleHue={ruleHue}
			anchor={anchor}
			paddingX="sm"
			paddingY={compact ? undefined : 'sm'}
			data-level={level}
			data-log-step={stepAnchor}
		>
			{children}
		</VerticalStack>
	);
}
