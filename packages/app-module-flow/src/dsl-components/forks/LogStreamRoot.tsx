/**
 * @fork
 * @upstream none
 * @lacks a shrinkable block that exposes its DOM element through a ref, for a scroll lookup; no dsl-ui layout component takes a ref
 * @considered VerticalStack, Section, Card
 */
import type { ReactNode, Ref } from 'react';

/** The root of the logs view; `rootRef` points at its element. */
export function LogStreamRoot({ rootRef, children }: { rootRef: Ref<HTMLDivElement>; children: ReactNode }) {
	return (
		<div ref={rootRef} className="min-w-0">
			{children}
		</div>
	);
}
