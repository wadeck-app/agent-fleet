/**
 * @fork
 * @upstream none
 * @lacks a top-aligned row of 0.75rem gap holding an optional side rail beside the main column; HorizontalStack centres its children
 * @considered HorizontalStack, VerticalStack, Section
 */
import type { ReactNode } from 'react';

/** The side rail (when shown) and the main column. */
export function LogNavLayout({ children }: { children: ReactNode }) {
	return <div className="flex items-start gap-3">{children}</div>;
}
