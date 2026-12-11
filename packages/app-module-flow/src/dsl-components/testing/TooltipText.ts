/**
 * The text of the dsl-ui Tooltip that describes `element` (its `aria-describedby` target, a `role="tooltip"` node).
 * Throws when the element has none: a missing tooltip must fail the test, not read as an empty string.
 */
export function tooltipText(element: Element): string {
	const id = element.getAttribute('aria-describedby');
	if (id === null) {
		throw new Error(`Element <${element.tagName.toLowerCase()}> has no aria-describedby: no Tooltip describes it.`);
	}
	const tooltip = document.getElementById(
		id.split(' ').find(candidate => document.getElementById(candidate)?.getAttribute('role') === 'tooltip') ?? ''
	);
	if (tooltip === null) {
		throw new Error(`No role="tooltip" node among the aria-describedby targets "${id}".`);
	}
	return tooltip.textContent ?? '';
}
