import { CodeBlock, Text, VerticalStack } from '@wadeck-app/dsl-ui';
import type { CappedText } from 'flow-core';

import { PREVIEW_CHARS } from './StepIODetails.js';

/** A captured output in a scrollable monospace block; a long one starts shortened (CodeBlock's Show more), the copy button takes the whole text. */
export function CappedBlock({
	title,
	capped,
	maxHeight,
	note,
}: {
	title: string;
	capped: CappedText;
	/** Tallest the block gets before it scrolls (CSS length). */
	maxHeight: string;
	/** Shown in plain view under the title, e.g. that the text is cut. */
	note?: string;
}) {
	// The title reads "stdout" or "stdout (last 2000 of 30880 characters)": the copy button names the stream only.
	const stream = title.split(' (')[0] ?? title;
	return (
		<VerticalStack gap="gap-1">
			<Text text={title} tone="muted" size="xs" weight="semibold" />
			{note !== undefined && <Text text={note} tone="warning" size="xs" weight="semibold" />}
			<CodeBlock
				text={capped.text}
				wrap
				maxHeight={maxHeight}
				maxChars={PREVIEW_CHARS}
				copyLabel={`Copy ${stream}`}
				ariaLabel={title}
			/>
		</VerticalStack>
	);
}
