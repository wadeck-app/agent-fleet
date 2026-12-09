import type { IOView } from '../StepIODetails.js';
import { DescriptionList } from './DescriptionList.js';
import { SectionHeading } from './SectionHeading.js';

/**
 * @fork
 * @upstream none
 * @lacks the recorded run facts of a step: a term/value grid, then titled bullet lists of attempts and relaunches, under one landmark; Section and Text render none of these
 * @considered Text, Section, Card, VerticalStack
 */
function LineList({ lines }: { lines: readonly string[] }) {
	return (
		<ul className="list-disc pl-4 text-xs">
			{lines.map(line => (
				<li key={line} className="break-words">
					{line}
				</li>
			))}
		</ul>
	);
}

/** Facts the record kept about the run of the step (exit code, session, tokens, cost, turns, tools, files), the attempts of a retried step and relaunch feedback. */
export function RunFactsSection({ view }: { view: IOView }) {
	if (view.run.length === 0 && view.attempts.length === 0 && view.relaunches.length === 0) {
		return null;
	}
	return (
		<section aria-label="Recorded run facts" className="flex flex-col gap-1">
			<DescriptionList
				wrap="all"
				facts={view.run.map(row => ({ label: row.label, title: row.title, value: row.value }))}
			/>
			{view.attempts.length > 0 && (
				<div>
					<SectionHeading show>Attempts</SectionHeading>
					<LineList lines={view.attempts} />
				</div>
			)}
			{view.relaunches.length > 0 && (
				<div>
					<SectionHeading show>Relaunched after a failed sub-step</SectionHeading>
					<LineList lines={view.relaunches} />
				</div>
			)}
		</section>
	);
}
