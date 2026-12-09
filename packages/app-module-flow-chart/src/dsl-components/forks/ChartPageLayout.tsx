import type { ReactNode } from 'react';

/**
 * @fork
 * @upstream none
 * @lacks a vertical column with a 0.75rem gap and no padding or border, to stack the page blocks of a chart; VerticalStack has its own spacing scale and no such exact gap
 * @considered VerticalStack, PageContent, PageSection, Section
 */
export function ChartPageLayout({ children }: { children: ReactNode }) {
	return <div className="flex flex-col gap-3">{children}</div>;
}
