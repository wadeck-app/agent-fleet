import { CodeBlock, Text, VerticalStack } from '@wadeck-app/dsl-ui';

/** The error of a failed step: a named landmark, an optional heading, and a red scrollable block with its copy button. */
export function ErrorTextBlock({
	error,
	maxHeight,
	showHeading,
}: {
	error: string;
	/** Tallest the block gets before it scrolls (CSS length). */
	maxHeight: string;
	showHeading: boolean;
}) {
	return (
		<VerticalStack as="section" ariaLabel="Error" gap="gap-1">
			{showHeading && <Text text="Error" tone="danger" size="xs" weight="semibold" />}
			<CodeBlock
				text={error}
				wrap
				tone="danger"
				maxHeight={maxHeight}
				copyLabel="Copy error"
				ariaLabel="Error text"
			/>
		</VerticalStack>
	);
}
