/**
 * @fork
 * @upstream none
 * @lacks an inline row indented by a tree depth with an optional coloured left rule; HorizontalStack has no indent or border option
 * @considered HorizontalStack, VerticalStack, Divider
 */
import type { ReactNode } from 'react';

/** A row indented by `depth`; with `ruleColor` set it carries a 2px rule on its left. */
export function StepTreeRow({
	depth,
	ruleColor,
	children,
}: {
	depth: number;
	ruleColor: string | null;
	children: ReactNode;
}) {
	return (
		<span
			data-depth={depth}
			className="flex min-w-0 items-center gap-1"
			style={{
				marginLeft: `${depth * 0.75}rem`,
				...(ruleColor !== null ? { borderLeft: `2px solid ${ruleColor}`, paddingLeft: '0.25rem' } : {}),
			}}
		>
			{children}
		</span>
	);
}
