import type { UpdateState } from '@wadeck-app/shared-updater';

/** Names the runs that hold the update back, with the command that releases each; nothing when the daemon lists none. */
function describeBlockers(health: Record<string, unknown> | null): string {
	const runs = health?.['active_executions'];
	if (!Array.isArray(runs) || runs.length === 0) {
		return '';
	}
	// violations-suppress: ts/no-unsafe-type-cast the daemon's own health body, untyped after HTTP
	const lines = (runs as { executionId: string; paused: boolean }[]).map(({ executionId, paused }) =>
		paused
			? `${executionId} is paused and stays so until \`flow unpause ${executionId}\` or \`flow cancel ${executionId}\``
			: `${executionId} is running (wait, or \`flow cancel ${executionId}\`)`
	);
	return `. Blocked by: ${lines.join('; ')}`;
}

/**
 * One-line, user-facing outcome for a terminal update state written by the current updater run.
 * Throws on a status it does not know: a new shared-updater status must be handled here explicitly.
 */
export function describeUpdateState(state: UpdateState, health: Record<string, unknown> | null = null): string {
	switch (state.status) {
		case 'success':
			return `updated to ${state.targetVersion}`;
		case 'deferred': {
			const retryInMinutes = Math.round(((state.retryAt ?? state.timestamp) - state.timestamp) / 60_000);
			return `deferred -- a flow execution is active on the daemon; will retry automatically in ${retryInMinutes} minute${retryInMinutes === 1 ? '' : 's'}${describeBlockers(health)}`;
		}
		case 'failed':
			return `update failed -- ${state.error}`;
		case 'rolled-back':
			return `update rolled back to ${state.previousVersion} -- new version failed its self-check`;
		case 'applying':
			// The updater repairs a leftover 'applying' journal on every run; ending on it means the repair
			// could not complete (e.g. an orphan npm process could not be stopped).
			return (
				`interrupted install not repaired -- an earlier \`npm install -g\` was cut (updater pid ${state.pid ?? 'unknown'}, ` +
				`target ${state.targetVersion ?? 'unknown'}). Run \`flow cli update\` again; see the updater log for details.`
			);
		case 'update-available':
			// Only written by the 'with-daemon' strategy -- the flow updater always uses 'without-daemon'.
			throw new Error(`[flow-updater] unexpected state status for the without-daemon strategy: ${state.status}`);
		default:
			throw new Error(`[flow-updater] unrecognized state status: ${String(state.status)}`);
	}
}
