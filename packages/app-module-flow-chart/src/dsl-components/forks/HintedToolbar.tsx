import type { ReactNode } from 'react';

/**
 * @fork
 * @upstream HintedToolbar
 * @lacks a wrapping row of a muted hint text and a role=toolbar group of buttons, space between; ActionBar and HorizontalStack take no hint and set no toolbar role
 * @considered ActionBar, HorizontalStack, Text, Section
 */
export function HintedToolbar({
	hint,
	label,
	children,
}: {
	hint: string | undefined;
	/** Accessible name of the toolbar. */
	label: string;
	children: ReactNode;
}) {
	return (
		<div className="flex flex-wrap items-center justify-between gap-2">
			<p className="min-w-0 text-xs text-muted">{hint}</p>
			<div className="flex flex-wrap gap-1" role="toolbar" aria-label={label}>
				{children}
			</div>
		</div>
	);
}
