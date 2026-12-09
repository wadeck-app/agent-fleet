/**
 * @fork
 * @upstream none
 * @lacks a bordered, rounded, clipped container with no padding; Card pads its content
 * @considered Card, Section, Divider
 */
import type { ReactNode } from 'react';

/** Frames the flat list of lines. */
export function BorderedFrame({ children }: { children: ReactNode }) {
	return <div className="overflow-hidden rounded-md border border-border">{children}</div>;
}
