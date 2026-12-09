/**
 * @fork
 * @upstream none
 * @lacks a block indented under a row cell, with a small top margin; no dsl-ui layout component sets margins
 * @considered VerticalStack, Collapsible, Section
 */
import type { ReactNode } from 'react';

/** The panel a log line opens under its cells. */
export function IndentedPanel({ children }: { children: ReactNode }) {
	return <div className="ml-6 mt-1">{children}</div>;
}
