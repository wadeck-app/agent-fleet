import type { Origin } from '@wadeck-app/project-sdk';
import { getBareErrorMessage } from 'shared-common/utils/getBareErrorMessage';

import { type FlowReference, isFileLikeReference } from '../cli/commands/FlowReference.js';
import { ProjectScopeError, type ResolvedProject } from '../config/ProjectScopeResolver.js';
import type { ClientCommand, DaemonResponse, ExecutionState } from '../ipc/Protocol.js';
import type { RunEnd, RunGateway, RunStartRequest, RunStatus } from './RunGateway.js';
import { RunStartError } from './RunStartError.js';

type RunCommand = Extract<ClientCommand, { type: 'run' }>;

/** Daemon `error.code` values that mean "no such flow" (RunDefinitionLoader). */
const UNKNOWN_FLOW_CODES: ReadonlySet<string> = new Set(['FLOW_NOT_FOUND', 'FLOW_VERSION_NOT_FOUND', 'FLOW_VERSION_INVALID']);

/** `detail` of a PROJECT_RESOLUTION_FAILED (ProjectScopeErrorCode) that means "no such project". */
const UNKNOWN_PROJECT_DETAILS: ReadonlySet<string> = new Set(['NO_PROJECT_IN_SCOPE', 'PROJECT_NOT_FOUND']);

const FLOW_FIX = 'Name a registered flow id (optionally id@x.y.z) of that project: see flow list.';
const PROJECT_FIX = 'Register the project with flow project add, or use the name, alias or id of a registered one.';

/** Everything the gateway touches outside itself; the daemon wiring supplies the real ones, tests fakes. */
export interface DaemonRunGatewayPorts {
	/** Delivers a run to the daemon (starting one when needed) and returns its answer: `sendToDaemon` of RunDaemonSender. */
	send(command: RunCommand): Promise<DaemonResponse>;
	/** The registered project of a name, alias or id. Throws `ProjectScopeError` when it cannot be determined. */
	resolveProject(projectRef: string): ResolvedProject;
	/** `resolveFlowReference` of FlowReference, scoped to `project`. */
	resolveFlow(flowRef: string, project: ResolvedProject): FlowReference;
	/** The execution record, or undefined when the daemon has none (the `ExecutionStore` that `flow history --id` reads). */
	findRecord(executionId: string): ExecutionState | undefined;
	/** Resolves with the record once the execution is completed or failed (`waitForCompletion` of ExecutionCompletionWaiter, no timeout). */
	waitForEnd(executionId: string): Promise<ExecutionState>;
	/** Project registry directory, sent as the CLI does so the daemon refuses a different one. */
	registryDir: string;
	now(): Date;
}

/**
 * The worker's run engine backed by the flow daemon. Idempotency is the daemon's: a `run` repeated with the same
 * `requestId` gets the first execution back (RunIdempotencyCache, 10 minutes, 1000 ids).
 */
export class DaemonRunGateway implements RunGateway {
	constructor(private readonly ports: DaemonRunGatewayPorts) {}

	async start(request: RunStartRequest): Promise<{ executionId: string }> {
		const project = this.resolveProject(request.project);
		if (project.path === undefined) {
			throw new Error(
				`Project ${project.name} has no folder, so no flow can run in it. Add one with: project paths add ${project.name} <folder>`
			);
		}
		const flow = this.resolveFlow(request.flow, project);
		const origin: Origin = {
			tool: `flow-request:${request.requester}`,
			at: this.ports.now().toISOString(),
			projectId: project.id,
			projectName: project.name,
		};
		const command: RunCommand = {
			type: 'run',
			flowFile: flow.flowFile,
			flowId: flow.flowId,
			registered: true,
			...(flow.flowVersion === undefined ? {} : { flowVersion: flow.flowVersion }),
			inputs: request.params,
			cwd: project.path,
			projectRef: project.id,
			registryDir: this.ports.registryDir,
			requestId: request.requestId,
			origin,
		};
		const response = await this.ports.send(command);
		switch (response.type) {
			case 'execution_started':
				return { executionId: response.executionId };
			case 'error':
				throw this.refusal(request, response);
			default:
				throw new Error(
					`The daemon answered "${response.type}" to the run of request ${request.requestId}; expected "execution_started". The CLI and the daemon are likely of different versions: update both with: flow cli update`
				);
		}
	}

	async awaitEnd(executionId: string): Promise<RunEnd> {
		return DaemonRunGateway.endOf(await this.ports.waitForEnd(executionId));
	}

	async statusOf(executionId: string): Promise<RunStatus> {
		const record = this.ports.findRecord(executionId);
		if (record === undefined) {
			return { state: 'unknown' };
		}
		switch (record.status) {
			case 'queued':
			case 'running':
			case 're-queued':
				return { state: 'running' };
			case 'completed':
			case 'failed':
				return { state: 'ended', end: DaemonRunGateway.endOf(record) };
			default:
				throw DaemonRunGateway.unknownStatus(record);
		}
	}

	private resolveProject(projectRef: string): ResolvedProject {
		try {
			return this.ports.resolveProject(projectRef);
		} catch (err) {
			if (err instanceof ProjectScopeError && (err.code === 'NO_PROJECT_IN_SCOPE' || err.code === 'PROJECT_NOT_FOUND')) {
				throw new RunStartError('unknown-project', getBareErrorMessage(err), PROJECT_FIX);
			}
			throw err;
		}
	}

	private resolveFlow(flowRef: string, project: ResolvedProject): Extract<FlowReference, { kind: 'registered' }> {
		// A requester names a flow id, never a file: a path (or a file of the project's folder shadowing an id) must not run.
		if (isFileLikeReference(flowRef)) {
			throw new RunStartError('unknown-flow', `"${flowRef}" is a file path, not a flow id.`, FLOW_FIX);
		}
		const resolved = this.ports.resolveFlow(flowRef, project);
		switch (resolved.kind) {
			case 'registered':
				return resolved;
			case 'file':
				throw new RunStartError(
					'unknown-flow',
					`"${flowRef}" matches a file in the project folder, not a registered flow id.`,
					FLOW_FIX
				);
			case 'error':
				throw new RunStartError('unknown-flow', resolved.error, FLOW_FIX);
			default:
				throw new Error(`Unhandled flow reference: ${JSON.stringify(resolved)}`);
		}
	}

	private refusal(request: RunStartRequest, response: Extract<DaemonResponse, { type: 'error' }>): Error {
		if (UNKNOWN_FLOW_CODES.has(response.code)) {
			return new RunStartError('unknown-flow', response.message, FLOW_FIX);
		}
		if (
			response.code === 'PROJECT_RESOLUTION_FAILED' &&
			response.detail !== undefined &&
			UNKNOWN_PROJECT_DETAILS.has(response.detail)
		) {
			return new RunStartError('unknown-project', response.message, PROJECT_FIX);
		}
		const detail = response.detail === undefined ? '' : `/${response.detail}`;
		return new Error(
			`The daemon refused the run of request ${request.requestId} [${response.code}${detail}]: ${response.message}`
		);
	}

	private static endOf(record: ExecutionState): RunEnd {
		const lastError = record.lastError === undefined ? {} : { lastError: record.lastError };
		switch (record.status) {
			case 'completed':
				return { status: 'completed', ...lastError };
			case 'failed':
				return { status: record.endReason === 'cancelled' ? 'cancelled' : 'failed', ...lastError };
			default:
				throw DaemonRunGateway.unknownStatus(record);
		}
	}

	private static unknownStatus(record: ExecutionState): Error {
		return new Error(
			`Execution ${record.executionId} has status "${String(record.status)}", which is not an ended or running status this gateway knows. Inspect it with: flow history --id ${record.executionId}`
		);
	}
}
