/**
 * @fork
 * @upstream none
 * @lacks a one-character disclosure toggle exposing aria-expanded with a rotated state, and its empty placeholder; ButtonAction takes a text label only and has no aria-expanded
 * @considered ButtonAction, Collapsible, Tooltip
 */

/** The toggle of a line (a button when `expandable`, an empty cell of the same width otherwise). */
export function LineDisclosure({
	expandable,
	open,
	onToggle,
}: {
	expandable: boolean;
	open: boolean;
	onToggle: () => void;
}) {
	return expandable ? (
		// violations-suppress: react/no-raw-button a one-character disclosure toggle needs aria-expanded; ButtonAction takes a text label only
		<button
			type="button"
			aria-expanded={open}
			aria-label={open ? 'Hide the whole message' : 'Show the whole message'}
			onClick={onToggle}
			className={`w-4 shrink-0 text-muted hover:text-content ${open ? 'rotate-90' : ''}`}
		>
			{'>'}
		</button>
	) : (
		<span className="w-4 shrink-0" />
	);
}
