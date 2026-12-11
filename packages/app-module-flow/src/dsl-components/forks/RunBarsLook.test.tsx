import { MemoryRouter } from 'react-router-dom';

import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { RunBarsBarLink } from './RunBarsBarLink.js';
import { RunBarsDayColumn } from './RunBarsDayColumn.js';

// These forks own their look, so the class checks live here (forks are exempt from no-look-pinning-tests).
describe('RunBars forks look', () => {
	it('the weekday label is 11px or more', () => {
		render(
			<RunBarsDayColumn title="Saturday" label="Sat">
				{null}
			</RunBarsDayColumn>
		);
		expect(screen.getByText('Sat').className).toMatch(/text-\[(1[1-9]|[2-9]\d)px\]|text-(xs|sm|base)\b/);
	});

	it('the bar link takes the whole height of its column, shows its focus and dims the bar on hover', () => {
		render(
			<MemoryRouter>
				<RunBarsBarLink to="/x" ariaLabel="Show" title="t" height={50} tone="completed" />
			</MemoryRouter>
		);
		const link = screen.getByRole('link');
		expect(link.className).toMatch(/(^| )focus-visible:/);
		expect(link.className).toMatch(/(^| )h-full( |$)/);
		expect(link.className).toMatch(/(^| )group( |$)/);
		expect(link.querySelector('[data-testid="run-bars-bar"]')!.className).toMatch(/group-hover:/);
	});
});
