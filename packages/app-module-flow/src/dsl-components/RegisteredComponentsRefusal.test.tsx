import { MemoryRouter } from 'react-router-dom';

import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import entries from './index.js';

describe('registry entries refuse the keys outside their contract', () => {
	it.each([
		['LogStream', 'entries, steps, runDurationMs, emptyMessage'],
		['RunList', 'runs, to, emptyMessage'],
		['RunBars', 'runs, truncated, to'],
	])('flow:%s names the keys sorted, why and the keys to keep, without rendering the component', (name, kept) => {
		const entry = entries.find(candidate => candidate.name === name)!;
		const { container } = render(
			<MemoryRouter>
				{entry.render({
					node: { $type: `flow:${name}`, $if: 'x', style: 'a', className: 'b' },
					registry: {},
					ctx: {},
				})}
			</MemoryRouter>
		);
		expect(screen.getByRole('alert').textContent).toBe(
			`flow:${name} does not accept className, style: its style is fixed. Keep only ${kept}.`
		);
		expect(container.children).toHaveLength(1);
	});
});
