import { loadRegistry, mainPath } from '@wadeck-app/project-sdk';

import { FlowRegistryFiles } from '../cli/commands/FlowRegistryFiles.js';
import { listRegisteredFlowIds } from '../cli/commands/RegisteredFlowIds.js';
import type { WorkerCatalog } from './WorkerCatalog.js';
import type { WorkerFlow } from './WorkerDocuments.js';

/**
 * The flows of every registered project: the ids of its own `.flow/flows.yml` (when it has a folder) and of its registry-side
 * `flows.yml`, the two files a run reads (FlowRegistryFiles). The registry is read at each call, so a project added later is
 * announced by the next registration.
 */
export class RegistryWorkerCatalog implements WorkerCatalog {
	constructor(private readonly registryDir: string) {}

	async flows(): Promise<WorkerFlow[]> {
		const registry = loadRegistry(this.registryDir);
		const flows: WorkerFlow[] = [];
		for (const project of registry.projects) {
			const folder = mainPath(project);
			const files = [
				...(folder === undefined ? [] : [FlowRegistryFiles.projectFileOf(folder)]),
				FlowRegistryFiles.registryFileOf(this.registryDir, project.id),
			];
			const ids = new Set<string>();
			for (const file of files) {
				const listed = listRegisteredFlowIds(file);
				if (listed === undefined) {
					throw new Error(
						`The flow registry ${file} of project ${project.name} cannot be read as a flow registry (a YAML map of flow id to flow; its includes: files must exist). ` +
							'Fix or remove the file: the worker cannot announce its flows without it.',
					);
				}
				listed.forEach(id => ids.add(id));
			}
			ids.forEach(flow => flows.push({ flow, project: project.name }));
		}
		return flows;
	}
}
