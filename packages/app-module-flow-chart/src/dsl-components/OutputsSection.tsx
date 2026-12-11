import { KeyValueList, Section, Text, VerticalStack } from '@wadeck-app/dsl-ui';

import type { IOView } from './StepIODetails.js';
import { ValueBlocks } from './ValueBlocks.js';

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
	const body = (
		<>
			{view.declaredOutputs.length > 0 && (
				<KeyValueList items={view.declaredOutputs.map(output => ({ label: output.name, value: output.text }))} />
			)}
			<ValueBlocks blocks={view.recordedOutputs} heightClass={blockHeightClass} />
			<ValueBlocks blocks={view.captured} heightClass={blockHeightClass} />
			{view.outputsNote !== '' && <Text text={view.outputsNote} tone="muted" size="xs" />}
		</>
	);
	// The title is dropped where the surrounding tab already names the block; the region keeps its name either way.
	return showHeading ? (
		<Section level={3} title="Outputs">
			{body}
		</Section>
	) : (
		<VerticalStack as="section" ariaLabel="Outputs" gap="gap-2">
			{body}
		</VerticalStack>
	);
}
