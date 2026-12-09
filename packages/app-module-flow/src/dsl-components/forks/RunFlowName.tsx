/**
 * @fork
 * @upstream none
 * @lacks a text that takes the room left in a flex row and ends with an ellipsis only when it does not fit, with its full text as tooltip; Text has no truncation option
 * @considered Text, Tooltip, HorizontalStack
 */

/** The flow name of a run row. */
export function RunFlowName({ children }: { children: string }) {
	return (
		<span className="min-w-0 flex-1 truncate" title={children}>
			{children}
		</span>
	);
}
