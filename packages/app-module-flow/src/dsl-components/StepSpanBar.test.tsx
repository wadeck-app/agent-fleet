import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { StepSpanBar } from './StepSpanBar.js';

describe('StepSpanBar', () => {
	it('draws the span of the step on the run as a progress bar from its start to its end', () => {
		render(<StepSpanBar bar={{ left: 20, width: 40 }} hue={120} />);
		const bar = screen.getByRole('progressbar');
		expect(bar.getAttribute('aria-valuetext')).toBe('from 20 to 60 of 100');
	});
});
