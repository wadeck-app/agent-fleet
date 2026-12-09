import type { ReactNode } from 'react';

import { CopyButton } from '@wadeck-app/dsl-ui';

/**
 * @fork
 * @upstream none
 * @lacks a titled block with a copy button, an optional warning note and a scrollable monospace pre with a height cap given by the caller; no dsl-ui component shows a captured output
 * @considered Text, Card, Section, Markdown, Notice
 */
// The height cap (`max-h-*`) comes from the density, whose classes are written out in full in PanelDensity.ts.
const BLOCK_CLASS =
	'overflow-auto whitespace-pre-wrap [overflow-wrap:anywhere] rounded-md border border-border bg-muted-bg p-2 font-mono text-xs text-content';

export function CappedTextBlock({
	title,
	text,
	copyText,
	copyLabel,
	heightClass,
	note,
	children,
}: {
	title: string;
	/** What the block shows. */
	text: string;
	/** What the copy button puts in the clipboard (the whole text, not the preview). */
	copyText: string;
	copyLabel: string;
	heightClass: string;
	/** Shown in plain view under the title, e.g. that the text is cut. */
	note?: string;
	/** Under the block, e.g. a show more button. */
	children?: ReactNode;
}) {
	return (
		<div>
			<div className="mb-1 flex flex-wrap items-center justify-between gap-2">
				<div className="text-xs font-semibold text-muted">{title}</div>
				<CopyButton text={copyText} label={copyLabel} />
			</div>
			{note !== undefined && <div className="mb-1 text-xs font-semibold text-warning-text">{note}</div>}
			<pre className={`${heightClass} ${BLOCK_CLASS}`} aria-label={title}>
				{text}
			</pre>
			{children}
		</div>
	);
}
