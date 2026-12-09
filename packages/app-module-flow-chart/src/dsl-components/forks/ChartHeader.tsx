import type { ReactNode } from 'react';

/**
 * @fork
 * @upstream none
 * @lacks the header of a flow chart: a truncated mono id with the file as tooltip, a muted line of name, summary and note, and the run mode with its status badge on the right; PageHeader has no mono truncated title nor a mode block
 * @considered PageHeader, Text, Badge, HorizontalStack
 */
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
	return (
		<header className="flex flex-wrap items-center justify-between gap-3">
			<div className="min-w-0">
				<h2 className="truncate font-mono text-lg font-semibold text-content" title={titleHint}>
					{title}
				</h2>
				<p className="text-xs text-muted">
					{alias !== undefined && <span>{alias}</span>}
					{' - '}
					{summary}
					{note !== undefined && ` - ${note}`}
				</p>
			</div>
			<div className="flex flex-wrap items-center gap-2">
				<div className="max-w-md">
					<p className="flex items-center gap-2 text-sm font-semibold text-content">
						<span>{modeTitle}</span>
						{modeBadge}
					</p>
					<p className="text-xs text-muted">{modeHint}</p>
				</div>
			</div>
		</header>
	);
}
