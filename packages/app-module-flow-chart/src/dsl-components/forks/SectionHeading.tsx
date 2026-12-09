/**
 * @fork
 * @upstream SectionHeading
 * @lacks a block-level small-caps title that is dropped when a flag says the surrounding tab already names it; Text is inline, Section renders a larger h2
 * @considered Text, Section, PageSection, Divider
 */
const HEADING_CLASS = 'text-xs font-semibold uppercase tracking-wide text-muted';

/** A small caps title of a block; dropped where the surrounding tab or section already names the block. */
export function SectionHeading({ show, children }: { show: boolean; children: string }) {
	return show ? <div className={HEADING_CLASS}>{children}</div> : null;
}
