import { projectToolDir } from '@wadeck-app/project-sdk';
import * as path from 'node:path';

import { listRegisteredFlowIds } from './RegisteredFlowIds';

/** The two flow registry files a project can have, by what they are called in messages. */
export interface FlowRegistryFileCandidates {
	/** `<project folder>/.flow/flows.yml`: the repository's own registry. */
	projectFile: string;
	/** `<registry>/projects/<id>/flow/config/flows.yml`: the registry kept outside the repository (same format). */
	registryFile: string;
	/** Name and id of the project, for messages. */
	projectLabel: string;
}

/** Which file serves a flow id, with the ids known across both files (`undefined`: a file could not be read, the daemon reports it). */
export type FlowRegistryFileSelection =
	{ ok: true; file: string; knownIds: string[] | undefined } | { ok: false; error: string };

/**
 * Chooses the flow registry file a flow id is run from, among the project's own `.flow/flows.yml` and the `flows.yml` of its
 * registry config folder (`projectToolDir(registryDir, id, 'flow', 'config')`, the folder that already holds the project's
 * `config.yml`). Both have the same format, `includes:` files being resolved against the directory of their registry file.
 *
 * Rules (the id is looked up in both files, `includes:` counted):
 * - found in one file only: that file serves it, whichever it is (the registry file is a fallback for a repository that has no
 *   entry, the repository's file is not overridden by it);
 * - found in both: an error naming both files, because picking one silently would run a flow the other file's author did not
 *   mean (an entry shadowing another one is never silent);
 * - found in neither: the project's file (the daemon then serves a snapshot of an earlier run, or refuses with the known ids);
 * - the project's file cannot be read: it is chosen and the daemon reports it, as before; the registry file cannot be read: an
 *   error naming it, since the duplicate check cannot be made without reading it.
 */
export class FlowRegistryFiles {
	/** The project's own registry, `<folder>/.flow/flows.yml`. */
	static projectFileOf(projectFolder: string): string {
		return path.join(projectFolder, '.flow', 'flows.yml');
	}

	/** The registry kept outside the repository, `<registry>/projects/<id>/flow/config/flows.yml` (it may not exist). */
	static registryFileOf(registryDir: string, projectId: string): string {
		return path.join(projectToolDir(registryDir, projectId, 'flow', 'config'), 'flows.yml');
	}

	static select(flowId: string, candidates: FlowRegistryFileCandidates): FlowRegistryFileSelection {
		const { projectFile, registryFile, projectLabel } = candidates;
		const projectIds = listRegisteredFlowIds(projectFile);
		if (projectIds === undefined) {
			return { ok: true, file: projectFile, knownIds: undefined };
		}
		const registryIds = listRegisteredFlowIds(registryFile);
		if (registryIds === undefined) {
			return {
				ok: false,
				error:
					`The flow registry ${registryFile} of project ${projectLabel} cannot be read as a flow registry ` +
					'(a YAML map of flow id to flow; its `includes:` files must exist). Fix or remove the file: ' +
					`it is read to find "${flowId}" and to refuse an id declared twice.`,
			};
		}
		const inProject = projectIds.includes(flowId);
		const inRegistry = registryIds.includes(flowId);
		if (inProject && inRegistry) {
			return {
				ok: false,
				error:
					`The flow id "${flowId}" is declared in both ${projectFile} and ${registryFile} (project ${projectLabel}). ` +
					'Remove it from one of them, or run the one you mean by its file path.',
			};
		}
		return {
			ok: true,
			file: inRegistry ? registryFile : projectFile,
			knownIds: [...new Set([...projectIds, ...registryIds])],
		};
	}
}
