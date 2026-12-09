/**
 * @fork
 * @upstream none
 * @lacks a full-width header button that holds badges and counts and exposes aria-expanded; ButtonAction takes a text label only and Collapsible has no wrapping header
 * @considered ButtonAction, Collapsible, Section
 */
import type { ReactNode } from 'react';

const HEADER_CLASS =
	'flex w-full flex-wrap items-center gap-2 bg-bg-secondary px-2 py-1.5 text-left text-sm hover:bg-surface-hover';

/** The clickable header of a section. */
export function SectionHeader({
	open,
	onToggle,
	children,
}: {
	open: boolean;
	onToggle: () => void;
	children: ReactNode;
}) {
	return (
		// violations-suppress: react/no-raw-button a section header holds badges and counts and needs aria-expanded; ButtonAction takes a text label only
		<button type="button" aria-expanded={open} onClick={onToggle} className={HEADER_CLASS}>
			{children}
		</button>
	);
}
