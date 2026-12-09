/**
 * @fork
 * @upstream none
 * @lacks a one-character disclosure arrow that rotates when open; no dsl-ui component draws a disclosure marker
 * @considered Collapsible, Text, Badge
 */

/** The arrow of a section header. */
export function SectionArrow({ open }: { open: boolean }) {
	return <span className={`w-3 shrink-0 text-muted ${open ? 'rotate-90' : ''}`}>{'>'}</span>;
}
