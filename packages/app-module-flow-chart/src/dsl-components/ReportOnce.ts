const reported = new Set<string>();

/**
 * Logs `message` the first time only: a render loop or a list of identical nodes must not flood the console.
 * For authoring mistakes (odd props) that the component survives; the warning says what was changed instead.
 */
export function reportOnce(message: string, log: (message: string) => void = console.warn): void {
	if (!reported.has(message)) {
		reported.add(message);
		log(message);
	}
}

/** Test hook: forget what was already reported, so one test's report cannot silence the next test's. */
export function resetReportedMessages(): void {
	reported.clear();
}
