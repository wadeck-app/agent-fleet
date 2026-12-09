/**
 * @fork
 * @upstream none
 * @lacks a vertical stack of 0.5rem gap; VerticalStack has no gap option
 * @considered VerticalStack, HorizontalStack, Section
 */
import type { ReactNode } from 'react';

/** The toolbar and the sections, one under the other. */
export function SectionsLayout({ children }: { children: ReactNode }) {
	return <div className="flex flex-col gap-2">{children}</div>;
}
