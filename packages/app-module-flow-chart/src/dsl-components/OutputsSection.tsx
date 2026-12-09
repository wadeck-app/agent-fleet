import type { IOView } from './StepIODetails.js';
import { ValueBlocks } from './ValueBlocks.js';
import { LabelledSection } from './forks/LabelledSection.js';
import { MutedNote } from './forks/MutedNote.js';
import { NamedList } from './forks/NamedList.js';
import { SectionHeading } from './forks/SectionHeading.js';

/** Declared outputs, the recorded outputs, the stdout / stderr kept and the note on what the record did not keep. */
export function OutputsSection({
	view,
	showHeading,
	blockHeightClass,
}: {
	view: IOView;
	showHeading: boolean;
	blockHeightClass: string;
}) {
	return (
		<LabelledSection label="Outputs">
			<SectionHeading show={showHeading}>Outputs</SectionHeading>
			{view.declaredOutputs.length > 0 && <NamedList items={view.declaredOutputs} />}
			<ValueBlocks blocks={view.recordedOutputs} heightClass={blockHeightClass} />
			<ValueBlocks blocks={view.captured} heightClass={blockHeightClass} />
			{view.outputsNote !== '' && <MutedNote>{view.outputsNote}</MutedNote>}
		</LabelledSection>
	);
}
