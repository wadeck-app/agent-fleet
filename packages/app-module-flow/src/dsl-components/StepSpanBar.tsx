import { Progress } from '@wadeck-app/dsl-ui';

import type { SpanBar } from './LogStreamModel.js';

/** The span of a step on the time line of the run (percent of the run), in the hue of the step. */
export function StepSpanBar({ bar, hue }: { bar: SpanBar; hue: number }) {
	return <Progress from={bar.left} value={bar.left + bar.width} max={100} hue={hue} size="sm" />;
}
