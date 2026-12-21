import type { StepDeferralRecord, StepState } from '../execution/ExecutionState.js';

/** Who did what, per party that produced the deferral. Unknown phase fails loudly: a record from a newer daemon must not print a wrong reason. */
function whoOf(deferral: StepDeferralRecord): string {
	switch (deferral.phase) {
		case 'worker':
			return `worker ${deferral.workerId} not ready`;
		case 'ack':
			return `worker ${deferral.workerId} did not acknowledge the readiness question`;
		case 'answer':
			return `worker ${deferral.workerId} did not answer the readiness question`;
		default:
			throw new Error(`Unknown step deferral phase ${JSON.stringify((deferral as { phase: unknown }).phase)}`);
	}
}

/**
 * The line `flow show` prints under a pending step that a worker keeps queued by not being ready, so the wait is explained
 * where the user looks (the daemon log has the same facts). Empty for a step without a deferral or one that is not pending.
 */
export function stepDeferralLines(step: StepState, prefix: string): string[] {
	const deferral = step.deferral;
	if (deferral === undefined || step.status !== 'pending') {
		return [];
	}
	return [
		`${prefix}waiting (${whoOf(deferral)}: ${deferral.reason} -- ${deferral.message}; retry in ${deferral.retryAfterSeconds}s; fails after ${deferral.maxWaitSeconds}s)`,
	];
}
