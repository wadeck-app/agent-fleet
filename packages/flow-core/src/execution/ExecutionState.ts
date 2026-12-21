import type { Origin } from '@wadeck-app/project-sdk';
import type { AttemptEndReason, StepMeta } from 'flow-engine/types';

// Single source of truth for the persisted execution shape: ExecutionStore (writer, flow-cli)
// and every reader (history, show, app-module) use these types.

// 're-queued' is reserved for v2 crash recovery. Unreachable in v1 but kept for backward compat.
export type ExecutionStatus = 'queued' | 'running' | 'completed' | 'failed' | 're-queued';
export type StepStatus = 'pending' | 'running' | 'completed' | 'failed';

/**
 * Why an execution ended when it was not by its own steps. `cancelled`: ended by `flow cancel`; the status is `failed`
 * (so every consumer of the status keeps its meaning) and `lastError` is `cancelled by user`.
 */
export type ExecutionEndReason = 'cancelled';

/** One recorded value: the (possibly cut) text and the length of the original, so a cut is never silent. */
export interface RecordedValue {
	text: string;
	/** True when `text` is shorter than the original (cut) or empty because a budget was spent. */
	truncated: boolean;
	/** Length of the original text, after secrets were masked. */
	chars: number;
}

/**
 * What a step attempt received and produced (format note: additive, absent on records written before it existed;
 * readers must treat absence as "not recorded for this run"). Every text was masked with the execution's secrets
 * BEFORE being cut. `inputs` keys: `inputs.NAME` (flow input), `env.NAME`, `secrets.NAME`, `prompt`. A new attempt
 * of the step replaces it. A model step's `stdout` is its final response.
 */
export interface StepIoRecord {
	inputs: Record<string, RecordedValue>;
	outputs: Record<string, RecordedValue>;
	/** Tail of the step's stdout. */
	stdout?: RecordedValue;
	/** Tail of the step's stderr. */
	stderr?: RecordedValue;
	/** True when any value above is cut or emptied. */
	truncated: boolean;
	/** Characters of text stored; counts against the per-execution budget. */
	storedChars: number;
}

/**
 * One field of a finished step's result that the worker cut, to fit the daemon's per-message limit. `field` is a dotted
 * path (`output.stdout`, `io.stdout`, `io.inputs.prompt`); the sizes are UTF-8 bytes of the text.
 */
export interface FrameTruncation {
	field: string;
	originalBytes: number;
	keptBytes: number;
}

/**
 * What started an attempt of a step: its first start, a `retry`, a `loop` (`onFailure.goto` or a sub-step round restart,
 * i.e. any re-run that is not a retry), a `relaunch` of a parent after a failed sub-step, or a `resume` of an unanswered
 * intervention.
 */
export type AttemptOrigin = 'first' | 'retry' | 'loop' | 'relaunch' | 'resume';

/**
 * How an attempt settled: `completed`, `failed` (the step reported a failure), `engine_failed` (the daemon failed it
 * itself: worker lost, stalled, refused), or `abandoned` (the execution ended while it was running).
 */
export type AttemptOutcome = 'completed' | 'failed' | 'engine_failed' | 'abandoned';

/**
 * One settled attempt of a step, written when the attempt ENDS (never at the next start, so the last attempt and a
 * crash are covered). Additive: absent on records written before it existed. Paths of written files are not kept here.
 *
 * Every figure is what the provider REPORTED for that attempt. `usd` absent means unknown (killed before its result,
 * codex, no metrics received), never zero. For claude the reported usd and tokens of a resumed session are
 * CUMULATIVE per session (measured), so these raw values must never be summed: use `summarizeStepCost`.
 */
export interface AttemptRecord {
	/** Attempt number, as in `StepState.attempts` when it started. */
	n: number;
	origin: AttemptOrigin;
	startedAt: string;
	endedAt: string;
	/** `endedAt - startedAt`: includes the time before the worker began. */
	durationMs: number;
	outcome: AttemptOutcome;
	endReason: AttemptEndReason;
	/** Failure message, cut to 500 characters and masked. */
	error?: string;
	model?: string;
	/** Provider that ran the attempt (`claude`, `opencode`, `codex`); absent on entries written before it was recorded. */
	provider?: string;
	/** Provider session id from the attempt's meta; attempts sharing it share a cumulative cost. Absent when none was reported or on older entries. */
	sessionId?: string;
	usd?: number;
	/**
	 * True when `usd` is an ESTIMATE from the token usage and a local price table (codex reports no cost), not a
	 * provider report. Present only with `usd`.
	 */
	estimated?: true;
	/** Date of the price table behind an estimated `usd`. Present exactly when `estimated` is. */
	pricesAsOf?: string;
	/** Why `usd` is absent, when the worker said (e.g. codex: the model is not in the price table). */
	usdUnknownReason?: string;
	tokens?: { input: number; output: number; cacheRead: number; cacheWrite: number };
	turns?: number;
	/** Total tool calls seen. */
	toolCalls?: number;
	/** True number of distinct files written (paths are only kept in `meta`, for the last attempt). */
	filesWrittenCount?: number;
	/** Position in `StepState.relaunches` of the relaunch that started this attempt. */
	relaunchIndex?: number;
}

/**
 * Totals of the oldest attempts folded out of `attemptLog` once it passes 50 entries for a step or 400 for an execution,
 * so totals stay correct and nothing is dropped silently.
 */
export interface AttemptOverflow {
	count: number;
	/** Sum of the known `usd` of the folded attempts. */
	usd: number;
	/** How many of the folded attempts had no known `usd`. */
	usdUnknownCount: number;
	durationMs: number;
}

/**
 * Why a queued step is kept back by a worker that is not ready (`worker.notReadyMaxWaitSeconds`), as `flow show` prints it.
 * Text is already secret-masked. Written when the step first gets deferred and replaced when the reason changes (the retry
 * time is the one of that moment, not a live countdown); removed when the step starts, settles, or the run ends.
 */
export interface StepDeferralRecord {
	/** Short code chosen by the worker, or by the daemon for its own timeouts. */
	reason: string;
	/** Human text, verbatim from the worker (masked), or the daemon's own for its timeouts. */
	message: string;
	/** Which party produced it: the alive ack timed out, the answer timed out, or the worker itself said not ready. */
	phase: 'ack' | 'answer' | 'worker';
	/** Id of the worker that was asked. */
	workerId: string;
	/** Declared source of that worker, when known. */
	workerSource?: string;
	/** ISO time the step was first deferred; the bounded wait counts from here, and a later reason keeps it. */
	since: string;
	/** Seconds after which the daemon asked again, as decided when this deferral was recorded. */
	retryAfterSeconds: number;
	/** `worker.notReadyMaxWaitSeconds`: the step fails when it has waited that long since `since`. */
	maxWaitSeconds: number;
}

export interface StepState {
	status: StepStatus;
	/** Present only while a pending step waits for a worker that is not ready; see {@link StepDeferralRecord}. Additive: absent on older records. */
	deferral?: StepDeferralRecord;
	startedAt?: string;
	completedAt?: string;
	/** True when this step was injected dynamically via provideSteps during execution. */
	injected?: boolean;
	/** Injected steps only: the steps it was declared to depend on (`depends`), so a chart can draw its edges. */
	dependsOn?: string[];
	/** Injected steps only: the step it was declared a sub-step of (`parent`). */
	parent?: string;
	/** Wave of a direct sub-step of a `waves` parent (`wave:`), recorded at start; absent on other steps and on older records. */
	wave?: number;
	/** Error message if the step failed. */
	error?: string;
	/** Why the step never ran (it is settled as `completed` without an attempt), e.g. a sub-step it depends on failed. */
	skippedReason?: string;
	/** Full stdout captured during the step's execution, when the step failed. */
	stdout?: string;
	/** Full stderr captured during the step's execution, when the step failed. */
	stderr?: string;
	/** Resolved inputs, outputs and stdout/stderr tails of the current attempt; see {@link StepIoRecord}. */
	io?: StepIoRecord;
	/** What the worker cut from the current attempt's result to fit one message; `flow show` flags it. Absent when nothing was cut. */
	frameTruncated?: FrameTruncation[];
	/** Execution metadata reported by the worker on step_completed (cost/tokens/duration). */
	meta?: StepMeta;
	/** Number of times the step was started (retries, onFailure loops, resumes); absent on records written before this existed. */
	attempts?: number;
	/** Wall-clock time spent in attempts before the current one, so retries stay visible in `flow show`. */
	priorAttemptsMs?: number;
	/** One entry per relaunch of this step caused by a failed sub-step, with the feedback it was resumed with (truncated). */
	relaunches?: { at: string; feedback: string }[];
	/**
	 * One entry per settled attempt, oldest first (see {@link AttemptRecord}); `meta` stays "the last attempt". Absent on
	 * records written before it existed: readers fall back to `meta` and `attempts`.
	 */
	attemptLog?: AttemptRecord[];
	/** Totals of the attempts folded out of `attemptLog` by its size caps. */
	attemptOverflow?: AttemptOverflow;
	/** How the attempt now running started; moved into its `attemptLog` entry when it settles. */
	runningAttempt?: { origin: AttemptOrigin; relaunchIndex?: number };
	/**
	 * Which source supplied the worker that ran this step, and which worker it was
	 * (T-06). Without this, a step's outcome cannot be attributed to the machine that
	 * produced it. Absent for steps that never started.
	 */
	sourceId?: string;
	workerId?: string;
}

export interface ExecutionState {
	executionId: string;
	flowFile: string;
	flowId: string;
	status: ExecutionStatus;
	currentSteps: string[];
	startedAt: string;
	completedAt: string | null;
	steps: Record<string, StepState>;
	/** Error message from the last failed step, surfaced to the CLI on flow failure. */
	lastError?: string;
	/** Additive: absent on every record written before `flow cancel` existed, and on a run that ended by its own steps. */
	endReason?: ExecutionEndReason;
	/**
	 * Project this run belongs to, so the projects with active runs can be listed (D#10).
	 *
	 * The daemon is a per-user machine-wide singleton serving every project at once, so
	 * without recording it per execution there is no way to answer "what is running, and
	 * where" -- the daemon's own cwd says nothing.
	 */
	projectRoot?: string;
	/**
	 * Registry id (project-sdk) of the project this run belongs to, written next to `projectRoot`. Additive: absent on
	 * records written before project ids existed, which stay readable (they only have `projectRoot`).
	 */
	projectId?: string;
	/**
	 * Where the run was started from, recorded only when that is not the project's own folder (`-p other` from another
	 * project or from outside any project). Additive: absent on older records and on runs started inside their project.
	 */
	origin?: Origin;
	/**
	 * Which definition ran (format note: additive, absent on records written before flow versions existed;
	 * readers must treat absence as "version not recorded"). The four fields below are written together, once, when
	 * the run starts, and never change afterwards (a `flow resume` keeps them).
	 * Semantic version of the definition; `0.0.0` when the flow declared none.
	 */
	flowVersion?: string;
	/** Full sha256 of the canonical definition: two runs with the same hash ran identical content. */
	definitionHash?: string;
	/** Immutable copy of the definition that ran: `<flowId>/<version>-<hash12>.yml` under the definitions directory. */
	definitionSnapshot?: string;
	/** How the version was chosen: `latest` known at run start, `pinned` by `flow run <id>@<version>`, or `file` (run by path, as is). */
	versionChoice?: VersionChoice;
	/**
	 * `.meta` directory of a plugin-provided workspace, written ONLY when the daemon itself created it (additive: absent
	 * on older records and when the directory pre-existed). The record pruner deletes it with the record. A `.meta`
	 * with no record naming it is never pruned.
	 */
	pluginMetaDir?: string;
	/**
	 * HOST directory of the workspace the run uses (pool slot clone, worktree, in-place project folder, shared folder...), as
	 * the provider returned it: what an external tool snapshots before cancelling a run. Written when the run gets its workspace
	 * (so absent while it waits for one, `workspaceWait`), and replaced by the path `adopt()` returns after a daemon restart.
	 * Additive: absent on older records. For a run placed on a sandbox worker it is still the host directory the daemon allocated.
	 */
	workspaceDir?: string;
	/**
	 * Present ONLY while the run waits for a workspace (a pool with no free slot): the run is `queued`, has done no work,
	 * and the daemon starts it when a slot is free, also after a daemon restart. Removed when the run starts, fails or is
	 * cancelled. Additive: absent on every older record and on a run that did not wait.
	 */
	workspaceWait?: WorkspaceWait;
	/**
	 * Present ONLY while the run is paused (`flow pause`): the run stays `running`, no new step is dispatched and the steps
	 * already running finish. Removed on `flow unpause` and when the run ends. Additive: absent on every older record.
	 * A daemon restart does not keep a paused run: the daemon holds a run in memory only, so the reconciler marks it failed.
	 */
	paused?: PausedState;
	/** Total time the run spent paused, added on each `flow unpause`. Additive: absent when it was never unpaused. */
	pausedMs?: number;
	/**
	 * How long the run waited for a workspace before it started (additive: absent on a run that did not wait). The wait is not
	 * part of the run: `startedAt` of a run that waited is the moment it got its workspace.
	 */
	workspaceWaitedMs?: number;
	/**
	 * The requirements (`requires:`) the daemon resolved when it ACCEPTED the run, enforced on every placement: `run` is the
	 * flow-level set (injected steps inherit it), `steps` the merged set of each declared step. A resume uses this record and
	 * never resolves the definition again. Deliberately outside the definition snapshot and its hash. Additive: absent on older
	 * records and on a run that requires nothing.
	 */
	requirements?: RunRequirementsRecord;
}

/** A paused run; see {@link ExecutionState.paused}. */
export interface PausedState {
	/** ISO time of the pause. */
	since: string;
	/** Why, as given to `flow pause --reason`; absent when none was given. */
	reason?: string;
}

/** A run that waits for a workspace. */
export interface WorkspaceWait {
	/** ISO time the run began to wait. */
	since: string;
	/** Why it waits, as the workspace provider last said it (who holds the slots). */
	message: string;
	/**
	 * The `run` request as the client sent it, to start the run again after a restart of the daemon. Secret inputs are
	 * REFERENCES (env://, file://), never values: literals are refused when the run is accepted.
	 */
	run: Record<string, unknown>;
}

export type VersionChoice = 'latest' | 'pinned' | 'file';

/** The resolved requirements of a run, as recorded when it was accepted; see {@link ExecutionState.requirements}. */
export interface RunRequirementsRecord {
	/** Flow-level `requires`, sorted and without duplicates. */
	run: string[];
	/**
	 * Flow plus step requirements of each declared step (`requires:` and the expansion of `profile:`), sorted and without
	 * duplicates.
	 */
	steps: Record<string, string[]>;
	/**
	 * The `profile:` names declared, for display only: the `run` and `steps` sets above already contain their expansion and
	 * are what is enforced. Absent when no profile was declared (and on records written before profiles existed).
	 */
	profiles?: {
		/** Flow-level profile. */
		run?: string;
		/** Step-level profile of each declared step that names one. */
		steps: Record<string, string>;
	};
	/**
	 * The `placement:` names declared, for display and for the run-start check only: the `run` and `steps` sets above already
	 * contain their expansion and are what is enforced. `run` is the flow default (what an injected step inherits), `steps`
	 * the placement each declared step names ITSELF (a step absent from it uses `run`). Absent when no placement was declared
	 * (and on records written before placements existed).
	 */
	placements?: {
		/** Flow-level default placement. */
		run?: string;
		/** Own placement of each declared step that names one. */
		steps: Record<string, string>;
	};
	/**
	 * Present when the daemon added requirements to model steps that the flow did not write (implicit confinement: a worker
	 * source guaranteeing the `agent` profile was configured when the run was accepted). The entries are ALREADY in the
	 * `steps` sets above and are what is enforced; this only says which ones were implicit, so the confinement of a run can be
	 * audited. A resume uses the stored sets and never evaluates the machine again. Also inherited by every step injected while
	 * the run goes (any type, script included). Present whenever a source covered the set and the flow has a model step, even
	 * when `steps` is empty (every model step already required it). Absent on older records, when no source covered the set,
	 * and for a flow without model step.
	 */
	implicit?: {
		/** The added entries, sorted. */
		requires: string[];
		/** The declared model steps that received them: possibly empty, never lists an injected step. */
		steps: string[];
	};
}
