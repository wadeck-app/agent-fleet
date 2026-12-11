import { KeyValueList, Section, Text, VerticalStack } from '@wadeck-app/dsl-ui';

import type { IOView } from './StepIODetails.js';
import { ValueBlocks } from './ValueBlocks.js';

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
	const body = (
		<>
			{view.inputs.length > 0 && (
				<KeyValueList items={view.inputs.map(input => ({ label: input.name, value: input.text }))} />
			)}
			<ValueBlocks blocks={view.recordedInputs} heightClass={blockHeightClass} />
			{view.inputsNote !== '' && <Text text={view.inputsNote} tone="muted" size="xs" />}
		</>
	);
	// The title is dropped where the surrounding tab already names the block; the region keeps its name either way.
	return showHeading ? (
		<Section level={3} title="Inputs">
			{body}
		</Section>
	) : (
		<VerticalStack as="section" ariaLabel="Inputs" gap="gap-2">
			{body}
		</VerticalStack>
	);
}
