import type { ReactNode } from 'react';

/**
 * ===========================================================================================
 * SPLIT LAYOUT - Two-Column Layout
 * ===========================================================================================
 *
 * Two-column flex layout for master-detail scenarios, shared by approaches A2 to A5.
 * Left column: main content (table, grid, etc.)
 * Right column: detail panel or secondary content
 *
 * A1 (event bus provider) and A6 (responsive, sticky panel) keep their own variant.
 *
 * Features:
 * - Configurable right panel width
 * - No className in pages
 *
 * ===========================================================================================
 */

export interface SplitLayoutProps {
	left: ReactNode;
	right: ReactNode;
	rightWidth?: 'sm' | 'md' | 'lg';
}

const RIGHT_WIDTH_CLASSES = {
	sm: 'w-72',
	md: 'w-96',
	lg: 'w-[36rem]',
} as const;

export function SplitLayout({ left, right, rightWidth = 'md' }: SplitLayoutProps) {
	return (
		<div className="flex h-full gap-4">
			<div className="flex-1">{left}</div>
			<div className={RIGHT_WIDTH_CLASSES[rightWidth]}>{right}</div>
		</div>
	);
}
