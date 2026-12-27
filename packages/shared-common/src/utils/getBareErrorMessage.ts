/**
 * The bare message of a caught value: an Error (or any object with a string `message`) gives its `message`, a string
 * gives itself, anything else gives `String(value)`. Unlike getErrorMessage, no "Error: " prefix is added.
 */
export function getBareErrorMessage(err: unknown): string {
	if (err instanceof Error) {
		// violations-suppress: ts/no-err-message-direct this helper is the one place that reads .message directly
		return err.message;
	}
	if (typeof err === 'string') {
		return err;
	}
	if (typeof err === 'object' && err !== null && 'message' in err) {
		const message: unknown = Reflect.get(err, 'message');
		if (typeof message === 'string') {
			return message;
		}
	}
	return String(err);
}
