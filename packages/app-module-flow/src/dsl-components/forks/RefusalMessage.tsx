/**
 * @fork
 * @upstream InlineAlert
 * @lacks a one-line inline text announced with role alert in the danger text colour and no box; Notice is a padded tinted box that clamps to three lines
 * @considered Notice, Text, Badge
 */
export function RefusalMessage({ children }: { children: string }) {
	return (
		<span role="alert" className="text-xs text-danger-text">
			{children}
		</span>
	);
}
