import type { IOView } from './StepIODetails.js';
import { ValueBlocks } from './ValueBlocks.js';
import { LabelledSection } from './forks/LabelledSection.js';
import { MutedNote } from './forks/MutedNote.js';
import { NamedList } from './forks/NamedList.js';
import { SectionHeading } from './forks/SectionHeading.js';

/** The inputs of the step as declared, the resolved values the run recorded, else the note that they are not. */
export function InputsSection({
	view,
	showHeading,
	blockHeightClass,
}: {
	view: IOView;
	showHeading: boolean;
	blockHeightClass: string;
}) {
	return (
		<LabelledSection label="Inputs">
			<SectionHeading show={showHeading}>Inputs</SectionHeading>
			{view.inputs.length > 0 && <NamedList items={view.inputs} />}
			<ValueBlocks blocks={view.recordedInputs} heightClass={blockHeightClass} />
			{view.inputsNote !== '' && <MutedNote>{view.inputsNote}</MutedNote>}
		</LabelledSection>
	);
}
