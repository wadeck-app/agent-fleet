/**
 * @fork
 * @upstream none
 * @lacks a sticky, height-capped side navigation holding a divided list of rows, offset below the app shell bar; no dsl-ui navigation sticks to the viewport with a scroll cap
 * @considered Card, Divider, Link, Section
 */
import type { ReactNode } from 'react';

/** The frame of the step index: a labelled `nav` sticking under the app shell bar, scrolling when taller than 75vh. */
export function StepIndexNav({ children }: { children: ReactNode }) {
	return (
		<nav
			aria-label="Step index"
			className="sticky top-[calc(var(--app-shell-bar-height,0px)+0.5rem)] max-h-[75vh] w-64 shrink-0 self-start overflow-y-auto rounded-md border border-border bg-surface"
		>
			<ul className="divide-y divide-border">{children}</ul>
		</nav>
	);
}
