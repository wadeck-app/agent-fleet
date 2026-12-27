import { Section, Text, VerticalStack } from '@wadeck-app/dsl-ui';

/** A titled list of recorded lines (attempts, relaunch feedback). */
export function LineList({ title, lines }: { title: string; lines: readonly string[] }) {
	return (
		<Section level={3} title={title}>
			<VerticalStack as="ul" gap="gap-1">
				{lines.map(line => (
					<VerticalStack as="li" key={line}>
						<Text text={line} size="xs" wrap="words" />
					</VerticalStack>
				))}
			</VerticalStack>
		</Section>
	);
}
