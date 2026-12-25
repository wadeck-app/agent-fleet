import { defaultRegistryDir } from '@wadeck-app/project-sdk';

import { resolveFlowReference, type FlowReference } from '../cli/commands/FlowReference.js';
import { ProjectScopeResolver, type ResolvedProject } from '../config/ProjectScopeResolver.js';
import type { DaemonResponse, ExecutionState } from '../ipc/Protocol.js';
import type { DaemonRunGatewayPorts } from '../requests/DaemonRunGateway.js';
import type { ExecutionStore } from '../storage/ExecutionStore.js';

export interface DaemonRunGatewayPortsDeps {
	/** The flow config directory (holds the snapshots of earlier runs, see FlowProjectSelection.configDir). */
	configDir: string;
	registryDir: string;
	/** The daemon's own `run` command (the table handed to the daemon kit): called directly, no socket to ourselves. */
	runCommand: (payload: unknown) => Promise<unknown> | unknown;
	executionStore: Pick<ExecutionStore, 'exists' | 'read'>;
	/** Resolves once the execution is completed or failed, without a timeout. */
	waitForEnd: (executionId: string) => Promise<ExecutionState>;
	now: () => Date;
}

/** The real ports of DaemonRunGateway, built from the pieces of the running daemon. */
export class DaemonRunGatewayPortsFactory {
	static create(deps: DaemonRunGatewayPortsDeps): DaemonRunGatewayPorts {
		const projects = new ProjectScopeResolver();
		return {
			send: async command => {
				const response = await deps.runCommand(command);
				if (typeof response !== 'object' || response === null || typeof (response as { type?: unknown }).type !== 'string') {
					throw new Error(
						`The daemon run command answered ${JSON.stringify(response)}, which is not a daemon response. Fix: report this as a flow-cli bug with the daemon log (flow logs).`
					);
				}
				return response as DaemonResponse;
			},
			// The flag form: a name, alias or id of a registered project. The cwd is not used to find it.
			resolveProject: (projectRef: string): ResolvedProject =>
				projects.resolve({ cwd: process.cwd(), projectRef, env: process.env }),
			resolveFlow: (flowRef: string, project: ResolvedProject): FlowReference => {
				if (project.path === undefined) {
					throw new Error(
						`Project ${project.name} has no folder, so no flow can be resolved in it. Add one with: project paths add ${project.name} <folder>`
					);
				}
				return resolveFlowReference(flowRef, project.path, { projectRef: project.id, configDir: deps.configDir });
			},
			findRecord: (executionId: string): ExecutionState | undefined =>
				deps.executionStore.exists(executionId) ? deps.executionStore.read(executionId) : undefined,
			waitForEnd: deps.waitForEnd,
			registryDir: deps.registryDir,
			now: deps.now,
		};
	}

	static defaultRegistryDir(): string {
		return defaultRegistryDir(process.env);
	}
}
