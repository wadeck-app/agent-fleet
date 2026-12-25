/** A request document that cannot be accepted: says what is wrong and how to fix it. `requestId` is set when readable. */
export class RequestRejectedError extends Error {
	constructor(
		readonly reason: string,
		readonly fix: string,
		readonly requestId?: string,
	) {
		super(`${reason} Fix: ${fix}`);
		this.name = 'RequestRejectedError';
	}
}
