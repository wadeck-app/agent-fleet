import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { LogRow } from './LogRow.js';
import { SectionFrame } from './SectionFrame.js';
import { StepChipStrip } from './StepChipStrip.js';
import { StepIndexNav } from './StepIndexNav.js';

// The shell top bar is sticky and publishes its height; what sticks to the viewport top or is scrolled to must clear it.
// These forks own the classes that do it, so the look-pinning checks live here (forks are exempt from no-look-pinning-tests).
const BAR = 'var(--app-shell-bar-height,0px)';

describe('forks under the sticky shell bar', () => {
	it('StepChipStrip sticks under the bar, not at the viewport top', () => {
		const { container } = render(
			<StepChipStrip>
				<span>chips</span>
			</StepChipStrip>
		);
		const strip = container.firstElementChild!;
		expect(strip.className).toContain('sticky');
		expect(strip.className).toMatch(/(^|\s)top-shell-bar(\s|$)/);
		expect(strip.className).not.toMatch(/(^|\s)top-0(\s|$)/);
	});

	it('StepIndexNav sticks 0.5rem under the bar', () => {
		const { container } = render(
			<StepIndexNav>
				<li>row</li>
			</StepIndexNav>
		);
		const rail = container.querySelector('nav[aria-label="Step index"]')!;
		expect(rail.className).toContain('sticky');
		expect(rail.className).toContain(`top-[calc(${BAR}+0.5rem)]`);
		expect(rail.className).not.toMatch(/(^|\s)top-2(\s|$)/);
	});

	it('LogRow keeps the bar clear when it is a scroll target', () => {
		const { container } = render(
			<ol>
				<LogRow level="info" stepAnchor="plan" anchor compact={false} stripeColor={null}>
					line
				</LogRow>
			</ol>
		);
		expect(container.querySelector('li[data-log-step]')!.className).toContain(`scroll-mt-[calc(${BAR}+0.5rem)]`);
	});

	it('SectionFrame keeps the bar clear when it is a scroll target', () => {
		const { container } = render(
			<SectionFrame label="plan" stepAnchor="plan" anchor>
				body
			</SectionFrame>
		);
		expect(container.querySelector('section[data-log-step]')!.className).toContain(
			`scroll-mt-[calc(${BAR}+0.5rem)]`
		);
	});
});
