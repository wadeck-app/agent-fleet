import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { LogRow } from './LogRow.js';

// A log line the step index scrolls to must clear the shell bar and the module tabs sub-bar (fork: class checks allowed here).
describe('LogRow as a scroll target', () => {
	it('keeps the shell stack clear when it is a scroll target', () => {
		const { container } = render(
			<ol>
				<LogRow level="info" stepAnchor="plan" anchor compact={false} stripeColor={null}>
					line
				</LogRow>
			</ol>
		);
		expect(container.querySelector('li[data-log-step]')!.className).toContain('scroll-mt-shell-stack');
	});
});
