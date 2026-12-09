/**
 * @fork
 * @upstream none
 * @lacks a bordered, rounded, clipped region labelled for assistive technology and usable as a scroll target; Section and Card have no scroll-target margin or data attribute
 * @considered Section, Card, Collapsible
 */
import type { ReactNode } from 'react';

import { SCROLL_TARGET_CLASS } from '../ScrollTargetClass.js';

/** A log section: `label` is its aria-label, `stepAnchor` its data-log-step (undefined: no attribute). */
export function SectionFrame({
	label,
	stepAnchor,
	anchor,
	children,
}: {
	label: string;
	stepAnchor: string | undefined;
	anchor: boolean;
	children: ReactNode;
}) {
	return (
		<section
			aria-label={label}
			data-log-step={stepAnchor}
			className={`${anchor ? SCROLL_TARGET_CLASS : ''} overflow-hidden rounded-md border border-border`}
		>
			{children}
		</section>
	);
}
