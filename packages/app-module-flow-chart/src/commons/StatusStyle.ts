import type { FlowGraphNode } from 'flow-core';

import type { NodeLookKey } from './NodeLookKey.js';

export type NodeStatus = NonNullable<FlowGraphNode['status']>;

/** Run order, as shown in the legend. */
export const STATUS_LEGEND: readonly NodeStatus[] = ['pending', 'running', 'completed', 'failed'];

/** The marker of a legend entry: one box of fill and border colours, or a dashed line (theme variables, so it follows light/dark). */
export interface LegendMarker {
	shape: 'bar' | 'line';
	/** Colours side by side (fill, border) of a box. */
	colors?: string[];
	/** Colour of a line. */
	color?: string;
	dash?: 'dashed';
}

export interface StatusStyle {
	/** The status word shown on the node and in the legend. */
	label: string;
	/** A glyph next to the word: the color is never the only carrier of the status. */
	glyph: string;
	/** Which look the node, the legend swatch and the panel badge wear (the classes live in dsl-forks/NodeLook.ts). */
	look: NodeLookKey;
	/** The marker of the legend entry: the fill and border colours the look has, as theme variables. */
	marker: LegendMarker;
}

const STYLES: Record<NodeStatus | 'none', StatusStyle> = {
	completed: {
		label: 'completed',
		glyph: '[ok]',
		look: 'completed',
		marker: { shape: 'bar', colors: ['var(--color-success-bg)', 'var(--color-success)'] },
	},
	failed: {
		label: 'failed',
		glyph: '[x]',
		look: 'failed',
		marker: { shape: 'bar', colors: ['var(--color-danger-bg)', 'var(--color-danger)'] },
	},
	running: {
		label: 'running',
		glyph: '[>]',
		look: 'running',
		marker: { shape: 'bar', colors: ['var(--color-info-bg)', 'var(--color-primary)'] },
	},
	pending: {
		label: 'pending',
		glyph: '[ ]',
		look: 'pending',
		marker: { shape: 'bar', colors: ['var(--color-muted-bg)', 'var(--color-border)'] },
	},
	none: {
		label: 'not run',
		glyph: '[-]',
		look: 'none',
		marker: { shape: 'bar', colors: ['var(--color-surface)', 'var(--color-border)'] },
	},
};

/** `undefined` is a node of a definition drawn without any run. Any other value must be a flow-core status. */
export function statusStyle(status: NodeStatus | undefined): StatusStyle {
	if (status === undefined) {
		return STYLES.none;
	}
	const style = (STYLES as Record<string, StatusStyle | undefined>)[status];
	if (style === undefined || status === ('none' as string)) {
		throw new Error(
			`Unknown step status '${String(status)}': expected one of ${STATUS_LEGEND.join(', ')}. flow-core added a status? Add it to StatusStyle.ts.`
		);
	}
	return style;
}
