import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { LogRow } from './LogRow.js';

function renderRow(props: Partial<Parameters<typeof LogRow>[0]> = {}) {
	return render(
		<ol>
			<LogRow level="info" stepAnchor="plan" anchor compact={false} ruleHue={undefined} {...props}>
				line
			</LogRow>
		</ol>
	);
}

describe('LogRow', () => {
	it('is the list item the rail scrolls to, carrying its step and level', () => {
		renderRow({ level: 'error' });
		const row = screen.getByRole('listitem');
		expect(row.tagName).toBe('LI');
		expect(row.getAttribute('data-log-step')).toBe('plan');
		expect(row.getAttribute('data-level')).toBe('error');
		expect(row.textContent).toBe('line');
	});

	it('carries no step attribute when it is not an anchor', () => {
		renderRow({ stepAnchor: undefined, anchor: false });
		expect(screen.getByRole('listitem').hasAttribute('data-log-step')).toBe(false);
	});
});
