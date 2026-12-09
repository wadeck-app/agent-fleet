/**
 * @fork
 * @upstream none
 * @lacks a top-aligned horizontal row with a 0.5rem gap; HorizontalStack centres its children and has no top alignment option
 * @considered HorizontalStack, VerticalStack, Divider
 */
import type { ReactNode } from 'react';

/** The cells of a log line, side by side and aligned on the top. */
export function LogRowLine({ children }: { children: ReactNode }) {
	return <div className="flex items-start gap-2">{children}</div>;
}
