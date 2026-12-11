/** Which look a node, a legend swatch or the panel badge wears: the status, or what the run's path says about the step. */
export type NodeLookKey = 'completed' | 'failed' | 'running' | 'pending' | 'none' | 'skipped' | 'not-reached';

export interface NodeLook {
	/** Classes of the node box (dsl-ui tokens only). */
	nodeClass: string;
	/** Classes of the small status badge. */
	badgeClass: string;
}

// Written out in full: Tailwind finds classes by scanning source text, so they cannot be assembled from parts.
// Lives in forks/ because a business component never styles (like PanelDensity.ts).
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
