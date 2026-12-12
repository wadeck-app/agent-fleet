import type { FlowGraphNode } from 'flow-core';

import type { NodeLookKey } from './NodeLookKey.js';

export type NodeStatus = NonNullable<FlowGraphNode['status']>;

/** Run order, as shown in the legend. */
export const STATUS_LEGEND: readonly NodeStatus[] = ['pending', 'running', 'completed', 'failed'];

export interface StatusStyle {
	/** The status word shown on the node and in the legend. */
	label: string;
	/** A glyph next to the word: the color is never the only carrier of the status. */
	glyph: string;
	/** Which look the node, the legend swatch and the panel badge wear (the classes live in dsl-forks/NodeLook.ts). */
	look: NodeLookKey;
}

const STYLES: Record<NodeStatus | 'none', StatusStyle> = {
	completed: {
		label: 'completed',
		glyph: '[ok]',
		look: 'completed',
	},
	failed: {
		label: 'failed',
		glyph: '[x]',
		look: 'failed',
	},
	running: {
		label: 'running',
		glyph: '[>]',
		look: 'running',
	},
	pending: {
		label: 'pending',
		glyph: '[ ]',
		look: 'pending',
	},
	none: {
		label: 'not run',
		glyph: '[-]',
		look: 'none',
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
