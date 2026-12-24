import { ORCH_DAEMON_JOB_ID, type CommandResult, runCommand } from './MacOrchDaemonJob';

/** What `flow stop` and `flow status` tell when an orch job keeps the daemon up. */
export interface OrchSupervision {
	jobId: string;
	/** The orch commands that keep the daemon down: kill stops the running job and cancels its restart. */
	keepDownCommand: string;
}

/** `orch` exit codes (its --help): 2 = orchestrator daemon not running, 3 = job not found. */
const ORCH_DAEMON_NOT_RUNNING = 2;
const ORCH_JOB_NOT_FOUND = 3;

/**
 * Is the flow daemon supervised by the orch job `flow-daemon` (enabled, restartOnExit)? Feature detection: no orch, no job,
 * a stopped orchestrator, an off job or one without restartOnExit all mean "not supervised"; any other orch answer is
 * reported, never guessed.
 */
export async function detectOrchSupervision(
	runOrch: (args: string[]) => Promise<CommandResult> = args => runCommand('orch', args)
): Promise<OrchSupervision | null> {
	const result = await runOrch(['show', ORCH_DAEMON_JOB_ID, '--json']);
	if (result.code === null || result.code === ORCH_JOB_NOT_FOUND || result.code === ORCH_DAEMON_NOT_RUNNING) {
		return null;
	}
	if (result.code !== 0) {
		throw new Error(
			`'orch show ${ORCH_DAEMON_JOB_ID} --json' failed (exit ${String(result.code)}): ${result.stderr.trim() || result.stdout.trim()}`
		);
	}
	let job: { enabled?: unknown; restartOnExit?: unknown };
	try {
		job = JSON.parse(result.stdout) as { enabled?: unknown; restartOnExit?: unknown };
	} catch {
		throw new Error(
			`'orch show ${ORCH_DAEMON_JOB_ID} --json' printed something that is not JSON: ${result.stdout.slice(0, 200)}`
		);
	}
	if (job.enabled === false || !job.restartOnExit) {
		return null;
	}
	return {
		jobId: ORCH_DAEMON_JOB_ID,
		keepDownCommand: `orch kill ${ORCH_DAEMON_JOB_ID} (until the next orch start; to keep it down for good: orch remove ${ORCH_DAEMON_JOB_ID})`,
	};
}
