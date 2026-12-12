import type { NodeLookKey } from '../commons/NodeLookKey.js';

/** The classes of a node box and its badge, per look (the keys live in commons/NodeLookKey.ts). */
export interface NodeLook {
	/** Classes of the node box (dsl-ui tokens only). */
	nodeClass: string;
	/** Classes of the small status badge. */
	badgeClass: string;
}

// Written out in full: Tailwind finds classes by scanning source text, so they cannot be assembled from parts.
// Lives in dsl-forks/ because a business component never styles (like PanelDensity.ts).
const LOOKS: Record<NodeLookKey, NodeLook> = {
	completed: {
		nodeClass: 'border-success bg-success-bg text-success-text',
		badgeClass: 'bg-success text-surface',
	},
	failed: {
		nodeClass: 'border-danger bg-danger-bg text-danger-text',
		badgeClass: 'bg-danger text-surface',
	},
	running: {
		nodeClass: 'border-primary bg-info-bg text-info-text',
		badgeClass: 'bg-primary text-surface',
	},
	pending: {
		nodeClass: 'border-border bg-muted-bg text-muted',
		badgeClass: 'bg-muted text-surface',
	},
	none: {
		nodeClass: 'border-border bg-surface text-content',
		badgeClass: 'bg-muted-bg text-muted',
	},
	skipped: {
		nodeClass: 'border-dashed border-border bg-surface text-muted',
		badgeClass: 'bg-muted-bg text-muted',
	},
	'not-reached': {
		nodeClass: 'border-dashed border-border bg-muted-bg text-muted',
		badgeClass: 'bg-muted-bg text-muted',
	},
};

export function nodeLook(key: NodeLookKey): NodeLook {
	return LOOKS[key];
}
