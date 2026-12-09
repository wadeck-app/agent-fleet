/**
 * @fork
 * @upstream none
 * @lacks a padded muted paragraph for an empty state; Text has no padding option
 * @considered Text, Card, Section
 */
import type { ReactNode } from 'react';

/** The text shown when the page has no line. */
export function EmptyLogNotice({ children }: { children: ReactNode }) {
	return <p className="px-3 py-2 text-sm text-muted">{children}</p>;
}
