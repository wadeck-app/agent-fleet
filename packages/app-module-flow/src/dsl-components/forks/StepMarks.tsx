/**
 * @fork
 * @upstream none
 * @lacks the marks of a flow step drawn from its execution order: a pill whose border and tint are a computed hue (dashed for a run event), a row indented by its tree depth with a coloured left rule, and a time-line span (an offset, coloured segment given in percent); Tag, Badge and Progress take a fixed variant, no computed hue and no offset
 * @considered Tag, Badge, Text, Tooltip, Progress, HorizontalStack
 */
import type { ReactNode } from 'react';

import { Tooltip } from '@wadeck-app/dsl-ui';

import { stepColor, stepHue } from '../LogStreamModel.js';
import { orderedName } from '../StepNames.js';

// A step has a hue from its execution order; the tint keeps the text readable in the light and the dark theme.
const PILL_CLASS = 'inline-block max-w-full truncate rounded border px-1.5 align-middle font-mono text-xs leading-5';
const NEUTRAL_PILL_CLASS = `${PILL_CLASS} border-border bg-muted-bg text-muted`;

/** The coloured badge of a step: order and name. */
export function StepPill({ stepId, order, event = false }: { stepId: string; order: number | null; event?: boolean }) {
	const hue = stepHue(order);
	const text = orderedName(stepId, order);
	if (hue === null) {
		return (
			// The tooltip repeats the visible text (useful when it is cut): not read twice by a screen reader.
			<Tooltip content={text} describe={false} shrinkable>
				<span className={NEUTRAL_PILL_CLASS}>{text}</span>
			</Tooltip>
		);
	}
	return (
		<Tooltip content={event ? `Run event about ${text}` : text} describe={event} shrinkable>
			<span
				className={PILL_CLASS}
				data-event={event ? 'true' : undefined}
				style={
					event
						? { borderStyle: 'dashed', borderColor: stepColor(hue) }
						: { backgroundColor: stepColor(hue, 0.18), borderColor: stepColor(hue) }
				}
			>
				{text}
			</span>
		</Tooltip>
	);
}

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

/** A 8rem track with a segment starting at `left` percent and `width` percent wide, filled with `color`. */
export function SpanBar({ left, width, color }: { left: number; width: number; color: string }) {
	return (
		<span className="block h-1.5 w-32 rounded bg-muted-bg">
			<span
				className="block h-1.5 rounded"
				style={{
					marginLeft: `${left}%`,
					width: `${width}%`,
					backgroundColor: color,
				}}
			/>
		</span>
	);
}
