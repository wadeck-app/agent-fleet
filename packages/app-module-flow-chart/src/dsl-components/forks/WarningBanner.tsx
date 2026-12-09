import type { ReactNode } from 'react';

/**
 * @fork
 * @upstream none
 * @lacks a warning-coloured banner with a caller-chosen live-region role and an optional accessible name, one paragraph per line; Notice does not let the caller set role and aria-label
 * @considered Notice, Card, Text
 */
export function WarningBanner({
	role,
	label,
	lines,
	children,
}: {
	role: 'alert' | 'status';
	/** Accessible name of the banner; omitted from the DOM when undefined. */
	label?: string;
	/** One paragraph per line, shown instead of the children. */
	lines?: readonly string[];
	children?: ReactNode;
}) {
	return (
		<div
			role={role}
			aria-label={label}
			className="rounded-md border border-warning bg-warning-bg px-3 py-2 text-sm text-warning-text"
		>
			{lines === undefined ? children : lines.map(line => <p key={line}>{line}</p>)}
		</div>
	);
}
