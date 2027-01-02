import type { RunRequirementsRecord } from 'flow-core';
import type { FlowScheduler } from 'flow-engine';

import type { AssignableStep, ExecutionContext } from '../ipc/Protocol';

/** The project an execution belongs to. */
export interface ExecutionProject {
	/** Registry id of the project: what workers attach to and what steps are routed by. */
	projectId: string;
	/** Folder of the project at the time of the run. */
	projectRoot: string;
}

/**
 * In-memory state of every execution the daemon is running.
 *
 * Held here, rather than in each class that needs a piece of it, so that "this execution is over"
 * is one removal: nothing else would ever delete these entries, and a long-lived daemon would keep
 * one per execution it has ever run.
 */
export class ExecutionRegistry {
	/** Per-execution FlowScheduler instances */
	private readonly schedulers = new Map<string, FlowScheduler>();
	/** Per-execution ExecutionContext */
	private readonly contexts = new Map<string, ExecutionContext>();
	/** Per-execution step counts (initial + injected), for the max-steps limit */
	private readonly stepCounts = new Map<string, number>();
	/** Step definitions by execution, consulted on failure to decide resumability. */
	private readonly stepDefinitions = new Map<string, Map<string, AssignableStep>>();
	/**
	 * Project each execution belongs to, for routing (D#9): its registry id (what workers attach to) and its folder.
	 * Every run has one; an execution unknown to this registry has none, which routing treats as "only daemon-created
	 * workers apply" rather than defaulting.
	 */
	private readonly projects = new Map<string, ExecutionProject>();
	/**
	 * Requirements resolved when each run was accepted (or read back from its record when it started again). Held per
	 * execution, so a step injected later inherits them.
	 */
	private readonly requirements = new Map<string, RunRequirementsRecord>();
	/** Workspace provider kind of each run (the flow's `workspace:`), read per placement so injected steps carry it too. */
	private readonly workspaceKinds = new Map<string, string>();
	/** The run command each execution was accepted with (without `requestId`): what a restart snapshot of a paused run needs. */
	private readonly runCommands = new Map<string, Record<string, unknown>>();
	/**
	 * Executions kept alive (not cleaned up) after a `user_intervention` step timed out
	 * unanswered, so a later `flow resume` can re-dispatch exactly that step.
	 */
	private readonly resumables = new Map<string, { stepId: string }>();
	/** Executions paused with `flow pause`: the dispatcher hands out none of their steps (the record's `paused` is what is shown). */
	private readonly pausedExecutions = new Set<string>();
	private activeCount = 0;
	private activeChangeListener: ((runningCount: number) => void) | undefined;

	/** Registers a started execution. */
	start(executionId: string, scheduler: FlowScheduler, context: ExecutionContext, steps: AssignableStep[]): void {
		this.schedulers.set(executionId, scheduler);
		this.contexts.set(executionId, context);
		this.stepDefinitions.set(executionId, new Map(steps.map(s => [s.id, s])));
		this.stepCounts.set(executionId, steps.length);
		this.activeCount++;
		this.notifyActiveChange();
	}

	/**
	 * Calls the listener, after every start, removal, pause and unpause, with the number of executions that are running and
	 * not paused. One listener per registry: a second call is a wiring mistake and throws.
	 */
	onActiveChange(listener: (runningCount: number) => void): void {
		if (this.activeChangeListener !== undefined) {
			throw new Error('ExecutionRegistry.onActiveChange: a listener is already registered.');
		}
		this.activeChangeListener = listener;
	}

	private notifyActiveChange(): void {
		if (this.activeChangeListener === undefined) {
			return;
		}
		let running = 0;
		for (const executionId of this.schedulers.keys()) {
			if (!this.pausedExecutions.has(executionId)) {
				running++;
			}
		}
		this.activeChangeListener(running);
	}

	/** Forgets everything held for an execution that is over. */
	remove(executionId: string): void {
		this.schedulers.delete(executionId);
		this.contexts.delete(executionId);
		this.stepDefinitions.delete(executionId);
		this.resumables.delete(executionId);
		this.stepCounts.delete(executionId);
		this.projects.delete(executionId);
		this.requirements.delete(executionId);
		this.workspaceKinds.delete(executionId);
		this.runCommands.delete(executionId);
		this.pausedExecutions.delete(executionId);
		this.activeCount--;
		this.notifyActiveChange();
	}

	scheduler(executionId: string): FlowScheduler | undefined {
		return this.schedulers.get(executionId);
	}

	context(executionId: string): ExecutionContext | undefined {
		return this.contexts.get(executionId);
	}

	/** Whether the scheduler still has work for this execution. */
	isActive(executionId: string): boolean {
		return this.schedulers.has(executionId);
	}

	/** The executions counted by {@link activeExecutionCount}, as shown to a user who waits on them. */
	activeExecutions(): { executionId: string; paused: boolean }[] {
		return [...this.schedulers.keys()].map(executionId => ({ executionId, paused: this.pausedExecutions.has(executionId) }));
	}

	activeExecutionCount(): number {
		return this.activeCount;
	}

	/** Stops handing out the steps of an execution until {@link unpause}. */
	pause(executionId: string): void {
		this.pausedExecutions.add(executionId);
		this.notifyActiveChange();
	}

	unpause(executionId: string): void {
		this.pausedExecutions.delete(executionId);
		this.notifyActiveChange();
	}

	isPaused(executionId: string): boolean {
		return this.pausedExecutions.has(executionId);
	}

	stepType(executionId: string, stepId: string): AssignableStep['type'] | undefined {
		return this.stepDefinitions.get(executionId)?.get(stepId)?.type;
	}

	/** The `when` condition and the `parent` the flow declares for a step; undefined for a step the registry does not know. */
	stepSkipFacts(executionId: string, stepId: string): { when?: string; parent?: string } | undefined {
		const step = this.stepDefinitions.get(executionId)?.get(stepId);
		return step === undefined ? undefined : { when: step.when, parent: step.parent };
	}

	stepCount(executionId: string): number {
		return this.stepCounts.get(executionId) ?? 0;
	}

	setStepCount(executionId: string, count: number): void {
		this.stepCounts.set(executionId, count);
	}

	/** Returns all known step IDs for an execution (initial + injected so far). */
	knownStepIds(executionId: string): Set<string> {
		return this.schedulers.get(executionId)?.getStepIds() ?? new Set();
	}

	setProject(executionId: string, project: ExecutionProject): void {
		this.projects.set(executionId, project);
	}

	projectOf(executionId: string): ExecutionProject | undefined {
		return this.projects.get(executionId);
	}

	/** Holds the requirements recorded for the execution; every placement of its steps, injected ones included, reads them. */
	bindRequirements(executionId: string, requirements: RunRequirementsRecord): void {
		this.requirements.set(executionId, requirements);
	}

	/** Holds the workspace provider kind of the execution's flow (see `FlowWorkspaceKind`). */
	bindWorkspaceKind(executionId: string, kind: string): void {
		this.workspaceKinds.set(executionId, kind);
	}

	/** Holds the run command of the execution, for the restart snapshot of a paused run. */
	bindRunCommand(executionId: string, run: Record<string, unknown>): void {
		this.runCommands.set(executionId, run);
	}

	runCommandOf(executionId: string): Record<string, unknown> | undefined {
		return this.runCommands.get(executionId);
	}

	/** The workspace provider kind of the execution, or undefined when it could not be determined. */
	workspaceKindOf(executionId: string): string | undefined {
		return this.workspaceKinds.get(executionId);
	}

	/** The requirements recorded for the execution, or undefined when the run requires nothing. */
	requirementsOf(executionId: string): RunRequirementsRecord | undefined {
		return this.requirements.get(executionId);
	}

	markResumable(executionId: string, stepId: string): void {
		this.resumables.set(executionId, { stepId });
	}

	resumable(executionId: string): { stepId: string } | undefined {
		return this.resumables.get(executionId);
	}

	clearResumable(executionId: string): void {
		this.resumables.delete(executionId);
	}

	resumableCount(): number {
		return this.resumables.size;
	}
}
