/**
 * @fork
 * @upstream none
 * @lacks a 14rem cell that may shrink to zero inside a wrapping flex row; no dsl-ui layout component sets a cell basis
 * @considered HorizontalStack, VerticalStack, Text
 */
import type { ReactNode } from 'react';

/** The cell of a section header that holds the step label. */
export function HeaderStepSlot({ children }: { children: ReactNode }) {
	return <span className="min-w-0 basis-56">{children}</span>;
}
