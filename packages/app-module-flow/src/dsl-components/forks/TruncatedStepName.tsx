/**
 * @fork
 * @upstream none
 * @lacks a single-line monospace name cut with an ellipsis and carrying its full text as tooltip, optionally small and muted; Text has no truncation or mono option
 * @considered Text, Tag, Tooltip
 */

/** The name of a step on one line, the full name in the tooltip. */
export function TruncatedStepName({ title, muted, children }: { title: string; muted: boolean; children: string }) {
	return (
		<span
			className={muted ? 'block truncate font-mono text-xs text-muted' : 'block truncate font-mono'}
			title={title}
		>
			{children}
		</span>
	);
}
