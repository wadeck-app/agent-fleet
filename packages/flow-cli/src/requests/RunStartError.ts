export type RunStartErrorKind = 'unknown-flow' | 'unknown-project' | 'missing-input';

/** The run cannot start for a reason of the request itself: becomes a `refused` result. */
export class RunStartError extends Error {
	constructor(
		readonly kind: RunStartErrorKind,
		readonly reason: string,
		readonly fix: string,
	) {
		super(`${reason} Fix: ${fix}`);
		this.name = 'RunStartError';
	}
}
