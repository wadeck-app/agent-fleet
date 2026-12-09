import type { ReactNode } from 'react';

/**
 * @fork
 * @upstream none
 * @lacks the loading, not-found and failure blocks of a chart with their roles and surface or danger looks; Notice and Spinner do not give these roles, names and layouts
 * @considered Notice, Spinner, Card, Section
 */
export function ChartStateNotice({
	kind,
	message,
	children,
}: {
	kind: 'loading' | 'not-found' | 'error';
	/** The text of the notice: unused by the loading kind, which has a fixed text. */
	message?: string;
	/** Not-found only: the action offered under the message. */
	children?: ReactNode;
}) {
	switch (kind) {
		case 'loading':
			return (
				<div role="status" className="rounded-lg border border-border bg-surface p-6 text-sm text-muted">
					Loading the flow chart...
				</div>
			);
		case 'not-found':
			return (
				<section
					role="status"
					aria-label="Execution not found"
					className="flex flex-col items-start gap-3 rounded-lg border border-border bg-surface p-6 text-sm text-content"
				>
					<h2 className="text-lg font-semibold">Execution not found</h2>
					<p>{message}</p>
					{children}
				</section>
			);
		case 'error':
			return (
				<div role="alert" className="rounded-lg border border-danger bg-danger-bg p-4 text-sm text-danger-text">
					<div className="mb-1 font-semibold">The flow chart cannot be shown</div>
					<div className="break-words">{message}</div>
				</div>
			);
		default:
			throw new Error(`Unknown chart state notice '${String(kind)}': add it to ChartStateNotice.tsx.`);
	}
}
