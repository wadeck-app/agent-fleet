import { describe, expect, it } from 'vitest';

import { PANEL_MEASURES } from './PanelMeasures.js';

describe('PANEL_MEASURES', () => {
	it('comfortable is the baseline: roomier body, captured blocks up to 14rem', () => {
		expect(PANEL_MEASURES.comfortable).toEqual({ bodyPadding: 'lg', blockGap: 'gap-3', blockMaxHeight: '14rem' });
	});

	it('compact takes less room everywhere: body, gap and captured blocks up to 8rem', () => {
		expect(PANEL_MEASURES.compact).toEqual({ bodyPadding: 'md', blockGap: 'gap-2', blockMaxHeight: '8rem' });
	});
});
