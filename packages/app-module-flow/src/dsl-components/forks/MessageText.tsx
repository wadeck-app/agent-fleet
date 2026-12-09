/**
 * @fork
 * @upstream none
 * @lacks a monospace flexible cell that is either truncated on one line or wrapped, optionally italic and muted, with a tooltip; Text has no truncate or wrap option
 * @considered Text, Tooltip, Markdown
 */
import type { ReactNode } from 'react';

/** The message cell of a log line: `truncate` keeps one line, `muted` is for run events. */
export function MessageText({
	truncate,
	muted,
	title,
	children,
}: {
	truncate: boolean;
	muted: boolean;
	title: string;
	children: ReactNode;
}) {
	return (
		<span
			className={`min-w-0 flex-1 font-mono ${truncate ? 'truncate' : 'break-words'} ${muted ? 'italic text-muted' : ''}`}
			title={title}
		>
			{children}
		</span>
	);
}
