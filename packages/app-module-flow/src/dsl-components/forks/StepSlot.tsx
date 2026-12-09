/**
 * @fork
 * @upstream none
 * @lacks a 14rem cell that does not grow, may shrink to zero and clips its content; no dsl-ui layout component sets a cell basis
 * @considered HorizontalStack, VerticalStack, Text
 */
import type { ReactNode } from 'react';

/** The step cell of a log line. */
export function StepSlot({ children }: { children: ReactNode }) {
	return <span className="min-w-0 shrink-0 basis-56 overflow-hidden">{children}</span>;
}
