/**
 * @fork
 * @upstream none
 * @lacks a small muted time element with a machine-readable datetime and its own exact tooltip that never wraps; DateText and RelativeDate do not let the caller set the tooltip
 * @considered DateText, RelativeDate, Text, Tooltip
 */

/** A time written by the caller: `dateTime` for machines, `title` the exact timestamp, `children` the short text. */
export function RunStartTime({ dateTime, title, children }: { dateTime: string; title: string; children: string }) {
	return (
		<span className="shrink-0 whitespace-nowrap text-xs text-muted">
			<time dateTime={dateTime} title={title}>
				{children}
			</time>
		</span>
	);
}
