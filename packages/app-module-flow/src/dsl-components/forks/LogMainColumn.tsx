/**
 * @fork
 * @upstream none
 * @lacks a column that fills the remaining width of a row and may shrink to zero; no dsl-ui layout component sets flex growth
 * @considered VerticalStack, HorizontalStack, Section
 */
import type { ReactNode } from 'react';

/** The column that holds the time caption and the lines. */
export function LogMainColumn({ children }: { children: ReactNode }) {
	return <div className="min-w-0 flex-1">{children}</div>;
}
