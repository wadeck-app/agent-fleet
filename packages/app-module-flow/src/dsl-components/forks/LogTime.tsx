/**
 * @fork
 * @upstream none
 * @lacks a right-aligned monospace time cell of fixed width with a machine-readable dateTime and a tooltip; Text renders no time element
 * @considered Text, Tooltip, Badge
 */
import type { ReactNode } from 'react';

/** A `<time>` cell; `wide` gives it the width of a clock time with milliseconds. */
export function LogTime({
	dateTime,
	title,
	wide,
	children,
}: {
	dateTime: string;
	title: string;
	wide: boolean;
	children: ReactNode;
}) {
	return (
		<time
			dateTime={dateTime}
			title={title}
			className={`${wide ? 'w-28' : 'w-20'} shrink-0 whitespace-nowrap text-right font-mono tabular-nums text-muted`}
		>
			{children}
		</time>
	);
}
