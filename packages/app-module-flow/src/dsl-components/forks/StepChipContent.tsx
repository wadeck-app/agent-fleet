/**
 * @fork
 * @upstream none
 * @lacks the inside of a chip made of a step pill followed by a muted count; ChipButton takes a text, not a composed content
 * @considered ChipButton, HorizontalStack, Text
 */
import type { ReactNode } from 'react';

/** A pill and its muted count side by side. */
export function StepChipContent({ pill, count }: { pill: ReactNode; count: number }) {
	return (
		<span className="inline-flex items-center gap-1">
			{pill}
			<span className="text-muted">{count}</span>
		</span>
	);
}
