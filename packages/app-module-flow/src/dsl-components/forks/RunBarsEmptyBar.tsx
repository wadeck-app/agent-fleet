/**
 * @fork
 * @upstream none
 * @lacks a zero-height placeholder keeping the column of its sibling bar, with no link and no focus; the dsl-ui Chart has no placeholder for an empty series
 * @considered Chart, Progress, Divider
 */

/** A bar with nothing to open: keeps the column of the other bar, takes no focus. */
export function RunBarsEmptyBar() {
	return <div data-testid="run-bars-bar" data-height={0} className="w-full max-w-4" style={{ height: '0%' }} />;
}
