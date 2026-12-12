import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { GraphLegend } from './GraphLegend.js';

function entries() {
	return within(screen.getByRole('list', { name: 'Legend' })).getAllByRole('listitem');
}

describe('GraphLegend', () => {
	it('lists the mode hint alone for a definition without edges', () => {
		render(<GraphLegend modeHint="Flow file" showStatuses={false} edgeKinds={new Set()} />);
		expect(entries().map(item => item.textContent)).toEqual(['Flow file']);
	});

	it('lists the four statuses, only when the graph carries a run', () => {
		render(<GraphLegend modeHint="Run" showStatuses edgeKinds={new Set()} />);
		expect(entries().map(item => item.textContent)).toEqual([
			'Run',
			'[ ] pending',
			'[>] running',
			'[ok] completed',
			'[x] failed',
		]);
	});

	it('lists the path looks present, the notes of a path and only the edge kinds drawn, in the order of the legend', () => {
		render(
			<GraphLegend
				modeHint="Run"
				showStatuses={false}
				pathLabels={new Set(['skipped'])}
				showPath
				edgeKinds={new Set(['loop', 'dependency'])}
			/>
		);
		const texts = entries().map(item => item.textContent);
		expect(texts[1]).toBe('[~] skipped');
		expect(texts[2]).toMatch(/^1, 2, \.\.\.: run order/);
		expect(texts[3]).toMatch(/^heavy edge/);
		expect(texts.slice(4)).toEqual(['depends on', 'on failure, goes back (retry loop)']);
	});
});
