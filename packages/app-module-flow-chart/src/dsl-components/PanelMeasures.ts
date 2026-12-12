import type { ScrollAreaProps } from '@wadeck-app/dsl-ui';

import type { StepPanelDensity } from '../commons/StepPanelTypes.js';

/** What differs between the densities, as dsl-ui prop values (the text size and the header padding stay in the frame fork). */
export interface PanelMeasures {
	/** Inner space of the scrolling body. */
	bodyPadding: NonNullable<ScrollAreaProps['padding']>;
	/** Gap between the blocks of the stacked body. */
	blockGap: 'gap-2' | 'gap-3';
	/** Tallest a captured output or error block gets before it scrolls (CSS length). */
	blockMaxHeight: string;
}

export const PANEL_MEASURES: Record<StepPanelDensity, PanelMeasures> = {
	comfortable: { bodyPadding: 'lg', blockGap: 'gap-3', blockMaxHeight: '14rem' },
	compact: { bodyPadding: 'md', blockGap: 'gap-2', blockMaxHeight: '8rem' },
};
