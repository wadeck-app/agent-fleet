import type { ReactNode } from 'react';

/**
 * @fork
 * @upstream LabelledSection
 * @lacks a section landmark named by aria-label with no visible title, children stacked with a small gap; Section only names itself through a visible h2 title
 * @considered Section, PageSection, VerticalStack
 */
export function LabelledSection({ label, children }: { label: string; children: ReactNode }) {
	return (
		<section aria-label={label} className="flex flex-col gap-2">
			{children}
		</section>
	);
}
