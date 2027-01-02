import type { HookDispatcher } from '@wadeck-app/shared-cli/HookDispatcher';
import type { ApprovalProvider, InteractivityPolicyProvider, WorkspaceProvider } from 'extension-points';
import {
	DefinitionSnapshotStore,
	FlowDefinitionResolver,
	definitionsDirOf,
	executionsDirOf,
	logsDirOf,
} from 'flow-core';
import type { FailureOrigin, FlowPluginOverrides, HostToolsConfinementPolicy } from 'flow-engine';
import type { StepMeta } from 'flow-engine/types';
import type { WebSocket } from 'ws';

import type { ClientCommand, DaemonResponse, InjectedStep, StepProgressDetail } from '../ipc/Protocol';
import { ExecutionStore } from '../storage/ExecutionStore';
import { LogWriter } from '../storage/LogWriter';
import type { WorkspaceProviderSource } from '../workspace/WorkspaceProviders';
import type { WorkerTypeRouting } from './BoundStepWait.js';
import { DaemonSecrets } from './DaemonSecrets.js';
import { ExecutionHooks } from './ExecutionHooks.js';
import { ExecutionPipeline } from './ExecutionPipeline.js';
import { ExecutionRegistry } from './ExecutionRegistry.js';
import { ReadyStepQueue } from './ReadyStepQueue.js';
import type { RunEndSettings, RunEndedListener } from './RunEndCoordinator.js';
import type { RunProject } from './RunProjectResolver.js';
import { DEFAULT_MAX_INJECTED_STEPS, DEFAULT_MAX_STEPS_PER_EXECUTION } from './StepInjection.js';
import { DEFAULT_STEP_SILENCE_LIMIT_MS } from './WorkerAssignmentSupervisor.js';
import type { WorkerProvisioner } from './WorkerProvisioner.js';
import type { ReadinessMessageOutcome } from './WorkerReadiness.js';
import type { WorkerRegistry } from './WorkerRegistry.js';

export { DEFAULT_STEP_SILENCE_LIMIT_MS, MAX_REDISPATCHES } from './WorkerAssignmentSupervisor.js';

/** Same as the daemon's defaults (`worker.runEventsEnabled`, `worker.ackTimeoutSeconds`). */
const DEFAULT_RUN_END_SETTINGS: RunEndSettings = { enabled: true, ackTimeoutMs: 30_000 };

/**
 * The daemon's entry point for everything about executions and the work handed to workers.
 *
 * A facade over the collaborators that each own one part of it: accepting a run
 * (`RunRequestHandler`), dispatching ready steps (`StepDispatcher`), supervising what workers hold
 * (`WorkerAssignmentSupervisor`), what a step's end means (`StepOutcomes`) and injected steps
 * (`StepInjection`).
 */
export class CommandHandler {
	private readonly executionStore: ExecutionStore;
	private readonly logWriter: LogWriter;
	private readonly executions = new ExecutionRegistry();
	private readonly queue = new ReadyStepQueue();
	private readonly hooks: ExecutionHooks;
	/** The collaborators that run an execution once it is accepted; see {@link ExecutionPipeline}. */
	private readonly pipeline: ExecutionPipeline;
	/** Kept as a member so a test can reach the outcomes collaborator the way it did before the pipeline existed. */
	private get outcomes(): ExecutionPipeline['outcomes'] {
		return this.pipeline.outcomes;
	}
	/**
	 * While draining, new runs are refused so in-flight executions can finish and a pending update
	 * can restart the daemon. Refused rather than queued: execution state lives only in this
	 * process's memory, so a queued run would be lost by the very restart the drain is waiting for.
	 * Not persisted: the restart that ends a drain also clears it.
	 */
	private draining = false;

	constructor(
		daemonDir: string,
		registry: WorkerRegistry,
		provisioner: WorkerProvisioner,
		hookDispatcher: HookDispatcher | undefined,
		executionStore: ExecutionStore | undefined,
		logWriter: LogWriter | undefined,
		allowAbsolutePaths: boolean = false,
		maxInjectedSteps: number = DEFAULT_MAX_INJECTED_STEPS,
		maxStepsPerExecution: number = DEFAULT_MAX_STEPS_PER_EXECUTION,
		/**
		 * Where a flow's workspace provider comes from. Absent: the built-in providers plus the config instances reachable
		 * through `resolvePerFlowWorkspaceProvider`. A test injects a stub here.
		 */
		workspaceProviders: WorkspaceProviderSource | undefined,
		/**
		 * Accepted and unused, on purpose.
		 *
		 * It was held here for "future worker injection", which cannot happen: a provider
		 * object does not cross a process boundary, and the CLI approval plugin reads its own
		 * `process.stdin` while the daemon runs detached with `stdio: 'ignore'` -- so a
		 * daemon-side instance could never reach a human (D#34). The worker builds its own
		 * (`WorkerCommand`). The parameter stays only so the daemon's existing call site keeps
		 * its shape; nothing here may start using it.
		 */
		_daemonSideApprovalProviderUnused: ApprovalProvider | undefined,
		resolvePerFlowWorkspaceProvider:
			((section: NonNullable<FlowPluginOverrides['workspace']>) => Promise<WorkspaceProvider>) | undefined,
		/**
		 * Asks every declared source for a worker (D#66).
		 *
		 * Injected because contacting a source needs the daemon's own wiring -- the relay
		 * registry, the published endpoint -- which this class deliberately knows nothing
		 * about. Optional so the many tests that never exercise provisioning stay unchanged.
		 */
		requestFromDeclaredSources: ((sourceIds?: ReadonlySet<string>) => void) | undefined,
		/**
		 * S9 policy deciding the fate of a step needing a human (D#39).
		 *
		 * Injectable so a test can bound the wait instead of waiting it out, and so the
		 * extension point can be served from config without touching this class.
		 */
		interactivityPolicy: InteractivityPolicyProvider | undefined,
		/**
		 * Silence after which an executing step is treated as stuck (`queue.stepSilenceLimit`).
		 *
		 * Generous by default: a model step can think for a long time without printing, and failing
		 * honest work is worse than noticing a wedged one late.
		 */
		stalledStepLimitMs: number = DEFAULT_STEP_SILENCE_LIMIT_MS,
		/**
		 * Resolves, hands out and masks the secrets the flows declare. The execution store and log
		 * writer built here share its masks; ones injected by the caller must be built with the same
		 * `ExecutionMasks` (the daemon does), or their output is not masked.
		 */
		daemonSecrets: DaemonSecrets = new DaemonSecrets(),
		/**
		 * Chooses the flow version a run follows and keeps its immutable snapshot under `<daemonDir>/definitions`.
		 * Injected so a test can use its own snapshot directory.
		 */
		definitionResolver: FlowDefinitionResolver = new FlowDefinitionResolver(
			new DefinitionSnapshotStore(definitionsDirOf(daemonDir))
		),
		/** Whether and how long workers that served a run are given to acknowledge its end (`worker.*` settings). */
		runEndSettings: RunEndSettings = DEFAULT_RUN_END_SETTINGS,
		/** Told, after the acknowledgements, that a run ended, so the worker type that owns the source can clean up. */
		runEndedListener: RunEndedListener | undefined,
		/**
		 * How steps with requirements are routed: the declared sources the guarantees come from, `worker.boundStepWaitSeconds`,
		 * and where the contact failures of the sources are kept. REQUIRED: a caller that dropped it would silently lose the
		 * contact information in the failure of a step with requirements. A test that needs no routing
		 * passes `emptyWorkerRouting()` (CommandHandlerTestHarness).
		 */
		workerRouting: WorkerTypeRouting,
		/** What `validation.hostToolsUnderConfinedProfile` says, applied when a run starts (a warning, or a refusal in error mode). */
		hostToolsPolicy: HostToolsConfinementPolicy
	) {
		this.executionStore =
			executionStore ?? new ExecutionStore(executionsDirOf(daemonDir), undefined, daemonSecrets.masks);
		this.logWriter = logWriter ?? new LogWriter(logsDirOf(daemonDir), undefined, daemonSecrets.masks);
		this.hooks = new ExecutionHooks(this.logWriter);
		this.pipeline = new ExecutionPipeline({
			daemonDir,
			registry,
			provisioner,
			executions: this.executions,
			queue: this.queue,
			hooks: this.hooks,
			executionStore: this.executionStore,
			logWriter: this.logWriter,
			daemonSecrets,
			workspaceProviders,
			resolvePerFlowWorkspaceProvider,
			requestFromDeclaredSources,
			interactivityPolicy,
			stalledStepLimitMs,
			definitionResolver,
			runEndSettings,
			runEndedListener,
			workerRouting,
			hostToolsPolicy,
			allowAbsolutePaths,
			maxInjectedSteps,
			maxStepsPerExecution,
		});
	}

	dispatchHook(
		executionId: string,
		event: Parameters<HookDispatcher['dispatch']>[0],
		payload: Record<string, unknown>
	): void {
		this.hooks.dispatch(executionId, event, payload);
	}

	removeExecutionHooks(executionId: string): void {
		this.hooks.remove(executionId);
	}

	/**
	 * Starts again, in the order they arrived, the runs that were waiting for a workspace when the previous daemon stopped
	 * (the store lists them after `reconcileInterruptedExecutions`, which leaves them alone). Resolves once each is either
	 * started or waiting again, not when it ends.
	 */
	async resumeWaitingExecutions(hooksFor: (project: RunProject) => HookDispatcher | undefined): Promise<void> {
		for (const executionId of this.executionStore.waitingExecutionIdsAtStart()) {
			await this.pipeline.runRequests.resumeWaiting(executionId, hooksFor);
		}
	}

	/**
	 * Restores, still paused, the runs that were paused (and persisted) when the previous daemon stopped (the store lists them after
	 * `reconcileInterruptedExecutions`, which keeps them). One after the other; a run that cannot be restored ends as failed with
	 * the reason. Call it before {@link resumeWaitingExecutions}: a pool slot a paused run holds must not go to a waiting one.
	 */
	async restorePausedExecutions(hooksFor: (project: RunProject) => HookDispatcher | undefined): Promise<void> {
		for (const executionId of this.executionStore.pausedExecutionIdsAtStart()) {
			await this.pipeline.pausedRestorer.restore(executionId, hooksFor);
		}
	}

	/** See {@link SchedulerIdleState.isQueueEmpty}. */
	isQueueEmpty(): boolean {
		return this.pipeline.idleState.isQueueEmpty();
	}

	/** See {@link ExecutionRegistry.activeExecutions}. */
	activeExecutions(): { executionId: string; paused: boolean }[] {
		return this.executions.activeExecutions();
	}

	/** See {@link SchedulerIdleState.hasActiveExecutions}. */
	hasActiveExecutions(): boolean {
		return this.pipeline.idleState.hasActiveExecutions();
	}

	/** See {@link SchedulerIdleState.isExecutionActive}. */
	isExecutionActive(executionId: string): boolean {
		return this.pipeline.idleState.isExecutionActive(executionId);
	}

	/** Consulted by the daemon's idle-exit check by name; see {@link SchedulerIdleState.hasResumableInterventions}. */
	hasResumableInterventions(): boolean {
		return this.pipeline.idleState.hasResumableInterventions();
	}

	/** Consulted by the daemon's idle-exit check by name; see {@link SchedulerIdleState.hasWaitingRuns}. */
	hasWaitingRuns(): boolean {
		return this.pipeline.idleState.hasWaitingRuns();
	}

	/** One-line snapshot for the idle-exit log entries; see {@link SchedulerIdleState.describe}. */
	describeIdleState(): string {
		return this.pipeline.idleState.describe();
	}

	/** See {@link SchedulerIdleState.hasPendingRunEnds}. */
	hasPendingRunEnds(): boolean {
		return this.pipeline.idleState.hasPendingRunEnds();
	}

	setDraining(draining: boolean): void {
		this.draining = draining;
	}

	isDraining(): boolean {
		return this.draining;
	}

	async handleRun(
		cmd: Extract<ClientCommand, { type: 'run' }>,
		hookDispatcher?: HookDispatcher,
		resolvedProject?: RunProject
	): Promise<DaemonResponse> {
		if (this.draining) {
			return {
				type: 'error',
				code: 'DAEMON_DRAINING',
				message:
					'The daemon is draining for a pending update and is not starting new flow runs. ' +
					'Retry once the update has been applied, or cancel the drain with: flow cli update --cancel-drain',
			};
		}
		return this.pipeline.runRequests.handleRun(cmd, hookDispatcher, resolvedProject);
	}

	/** See {@link WorkerAssignmentSupervisor.verifyAssignment}. */
	verifyAssignment(worker: WebSocket, assignmentId: string, executionId: string, stepId: string): boolean {
		return this.pipeline.supervisor.verifyAssignment(worker, assignmentId, executionId, stepId);
	}

	/** As {@link verifyAssignment}, for messages that name no step (inject_steps). */
	verifyAssignmentScope(worker: WebSocket, assignmentId: string, executionId: string): boolean {
		return this.pipeline.supervisor.verifyAssignmentScope(worker, assignmentId, executionId);
	}

	/** Closes an assignment once its outcome has been accepted. */
	settleAssignment(assignmentId: string): void {
		this.pipeline.supervisor.settleAssignment(assignmentId);
	}

	/** Records that a worker is still saying something about an assignment it holds. */
	noteAssignmentActivity(assignmentId: string, detail?: StepProgressDetail): void {
		this.pipeline.supervisor.noteAssignmentActivity(assignmentId, detail);
	}

	/** Called on a timer by `Daemon`; see {@link WorkerAssignmentSupervisor.failStalledSteps}. */
	failStalledSteps(): void {
		this.pipeline.supervisor.failStalledSteps();
	}

	/** Records that a worker has begun executing an assigned step (D#65). */
	onStepStarted(worker: WebSocket, assignmentId: string, executionId: string, stepId: string): void {
		this.pipeline.supervisor.onStepStarted(worker, assignmentId, executionId, stepId);
	}

	/**
	 * Decides what happens to the steps a disconnected worker was holding (D#65).
	 *
	 * Deliberately does **not** dispatch: `Daemon` calls `tryDispatch()` once the worker is removed.
	 */
	handleWorkerDisconnect(
		worker: WebSocket,
		describeLostStep?: (executionId: string, stepId: string) => string | undefined
	): void {
		this.pipeline.handleWorkerDisconnect(worker, describeLostStep);
	}

	/** A worker answered `run_end`; see {@link RunEndCoordinator.handleAck}. */
	onRunEndAck(worker: WebSocket, executionId: string): void {
		this.pipeline.runEnd.handleAck(worker, executionId);
	}

	/** A worker acknowledged a `readiness_request`; see `WorkerReadiness.handleAlive`. */
	onReadinessAlive(worker: WebSocket, requestId: string): ReadinessMessageOutcome {
		return this.pipeline.dispatcher.onReadinessAlive(worker, requestId);
	}

	/** A worker sent the verdict of a `readiness_request`; see `WorkerReadiness.handleAnswer`. */
	onReadinessAnswer(worker: WebSocket, requestId: string, answer: unknown): ReadinessMessageOutcome {
		return this.pipeline.dispatcher.onReadinessAnswer(worker, requestId, answer);
	}

	/** Tells the workers of every run in progress that the daemon is stopping; see {@link RunEndCoordinator.announceDaemonStop}. */
	announceDaemonStop(): Promise<void> {
		return this.pipeline.announceDaemonStop();
	}

	/** Called by Daemon when a worker reports step_completed. */
	onStepCompleted(executionId: string, stepId: string, rawOutput: Record<string, unknown>, rawMeta?: StepMeta): void {
		this.pipeline.outcomes.onStepCompleted(executionId, stepId, rawOutput, rawMeta);
	}

	/** Called by Daemon when a worker reports step_failed. */
	onStepFailed(
		executionId: string,
		stepId: string,
		rawError: string,
		rawOutputs?: Record<string, unknown>,
		origin?: FailureOrigin
	): void {
		this.pipeline.outcomes.onStepFailed(executionId, stepId, rawError, rawOutputs, origin);
	}

	/** Resumes an execution kept alive after an unanswered `user_intervention` step; see {@link StepOutcomes.handleResume}. */
	handleResume(executionId: string): DaemonResponse {
		return this.pipeline.outcomes.handleResume(executionId);
	}

	/** Ends one execution in any non-terminal state without touching the others; see {@link ExecutionCanceller}. */
	handleCancel(cmd: Extract<ClientCommand, { type: 'cancel' }>): DaemonResponse {
		return this.pipeline.canceller.cancel(cmd.executionId, cmd.projectId);
	}

	/** Holds back the new steps of one running execution; see {@link ExecutionPauser}. */
	handlePause(cmd: Extract<ClientCommand, { type: 'pause' }>): DaemonResponse {
		return this.pipeline.pauser.pause(cmd.executionId, cmd.reason, cmd.projectId);
	}

	/** Releases a paused execution; see {@link ExecutionPauser}. */
	handleUnpause(cmd: Extract<ClientCommand, { type: 'unpause' }>): DaemonResponse {
		return this.pipeline.pauser.unpause(cmd.executionId, cmd.projectId);
	}

	/** Called by Daemon for inject_steps messages. */
	injectSteps(executionId: string, injectedSteps: InjectedStep[]): void {
		this.pipeline.injection.injectSteps(executionId, injectedSteps);
	}

	/** Hands out as many queued steps as current capacity allows; see {@link StepDispatcher.tryDispatch}. */
	tryDispatch(): void {
		this.pipeline.tryDispatch();
	}

	/** Told how many executions are running and not paused, after every change; see {@link ExecutionRegistry.onActiveChange}. */
	onRunningExecutionsChange(listener: (runningCount: number) => void): void {
		this.executions.onActiveChange(listener);
	}

	/** Told how many runs await the end of their `run_end` acknowledgement wait, after every change; see {@link RunEndCoordinator.onAwaitingEndChange}. */
	onAwaitingRunEndChange(listener: (awaitingCount: number) => void): void {
		this.pipeline.runEnd.onAwaitingEndChange(listener);
	}

	/** Drops work scheduled for later, when the daemon is shutting down; see {@link UnmetDemandCoverage.stop}. */
	stopBackgroundWork(): void {
		// First: the stop releases slots (the workers go, the runs end); no waiting run may take one on its way out.
		this.pipeline.waitSupervisor.stop();
		this.pipeline.demand.stop();
		this.pipeline.dispatcher.stop();
		this.pipeline.runRequests.forgetRequests();
	}
}
