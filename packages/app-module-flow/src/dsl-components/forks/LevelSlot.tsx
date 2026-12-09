/**
 * @fork
 * @upstream none
 * @lacks a fixed-width cell that does not shrink in a flex row, 2rem or 4rem wide; no dsl-ui layout component sets a cell width
 * @considered HorizontalStack, Badge, Text
 */
import type { ReactNode } from 'react';

/** The level cell of a log line, narrow when `compact`. */
export function LevelSlot({ compact, children }: { compact: boolean; children: ReactNode }) {
	return <span className={compact ? 'w-8 shrink-0' : 'w-16 shrink-0'}>{children}</span>;
}
