/**
 * @fork
 * @upstream none
 * @lacks a thin full-width baseline marking a day without data inside a chart column; the dsl-ui Chart draws nothing for a zero
 * @considered Chart, Divider, Progress
 */

/** The baseline of a day without run. */
export function RunBarsBaseline() {
	return <div data-testid="run-bars-baseline" className="h-0.5 w-full rounded-full bg-border" />;
}
