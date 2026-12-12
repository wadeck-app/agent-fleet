import type { StepPanelDensity } from '../commons/StepPanelTypes.js';

/** Classes of the frame that differ between the densities, written out in full: Tailwind finds classes by scanning source text. */
export interface DensityClasses {
	/** Text size of the whole panel. */
	text: string;
	/** Padding of the header. */
	padding: string;
}

export const DENSITY_CLASSES: Record<StepPanelDensity, DensityClasses> = {
	comfortable: { text: 'text-sm', padding: 'px-4 py-3' },
	compact: { text: 'text-xs', padding: 'px-3 py-2' },
};
