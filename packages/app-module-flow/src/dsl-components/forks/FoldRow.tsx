/**
 * @fork
 * @upstream none
 * @lacks a list item holding a dashed text-look disclosure button with aria-expanded and aria-label; ButtonAction has neither
 * @considered ButtonAction, Collapsible, Text
 */
import type { ReactNode } from 'react';

const FOLD_CLASS = 'ml-6 rounded border border-dashed border-border px-2 py-0.5 text-muted hover:text-content';

/** The row that folds or shows a run of quiet lines. */
export function FoldRow({
	open,
	ariaLabel,
	onToggle,
	children,
}: {
	open: boolean;
	ariaLabel: string;
	onToggle: () => void;
	children: ReactNode;
}) {
	return (
		<li className="px-2 py-0.5 text-xs">
			{/* violations-suppress: react/no-raw-button a disclosure that sits inline in the list needs aria-expanded and a text look; ButtonAction has neither */}
			<button type="button" aria-expanded={open} aria-label={ariaLabel} onClick={onToggle} className={FOLD_CLASS}>
				{children}
			</button>
		</li>
	);
}
