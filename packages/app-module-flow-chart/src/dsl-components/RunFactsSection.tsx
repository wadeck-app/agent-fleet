import { KeyValueList, VerticalStack } from '@wadeck-app/dsl-ui';

import { LineList } from './LineList.js';
import type { IOView } from './StepIODetails.js';

/** Facts the record kept about the run of the step (exit code, session, tokens, cost, turns, tools, files), the attempts of a retried step and relaunch feedback. */
export function RunFactsSection({ view }: { view: IOView }) {
	if (view.run.length === 0 && view.attempts.length === 0 && view.relaunches.length === 0) {
		return null;
	}
	return (
		<VerticalStack as="section" ariaLabel="Recorded run facts" gap="gap-2">
			{view.run.length > 0 && (
				<KeyValueList items={view.run.map(row => ({ label: row.label, value: row.value, breakAll: true }))} />
			)}
			{view.attempts.length > 0 && <LineList title="Attempts" lines={view.attempts} />}
			{view.relaunches.length > 0 && (
				<LineList title="Relaunched after a failed sub-step" lines={view.relaunches} />
			)}
		</VerticalStack>
	);
}
