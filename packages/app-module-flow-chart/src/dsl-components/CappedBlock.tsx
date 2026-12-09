import { useState } from 'react';

import { ButtonAction } from '@wadeck-app/dsl-ui';
import type { CappedText } from 'flow-core';

import { PREVIEW_CHARS, previewOf } from './StepIODetails.js';
import { CappedTextBlock } from './forks/CappedTextBlock.js';

/** A captured output in a scrollable monospace block; a long one starts shortened, with a button to show the rest. */
export function CappedBlock({
	title,
	capped,
	heightClass,
	note,
}: {
	title: string;
	capped: CappedText;
	heightClass: string;
	/** Shown in plain view under the title, e.g. that the text is cut. */
	note?: string;
}) {
	const [expanded, setExpanded] = useState(false);
	const { text, hiddenChars } = previewOf(capped, expanded);
	const longer = capped.text.length > PREVIEW_CHARS;
	// The title reads "stdout" or "stdout (last 2000 of 30880 characters)": the copy button names the stream only.
	const stream = title.split(' (')[0] ?? title;
	return (
		<CappedTextBlock
			title={title}
			text={text}
			copyText={capped.text}
			copyLabel={`Copy ${stream}`}
			heightClass={heightClass}
			note={note}
		>
			{longer && (
				<ButtonAction
					label={expanded ? 'Show less' : `Show more (${hiddenChars} more characters)`}
					variant="secondary"
					size="sm"
					onClick={() => setExpanded(!expanded)}
				/>
			)}
		</CappedTextBlock>
	);
}
