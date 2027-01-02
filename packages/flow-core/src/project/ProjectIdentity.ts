import { defaultRegistryDir, findProjectById, loadDeleted, loadRegistry } from '@wadeck-app/project-sdk';
import type { Project } from '@wadeck-app/project-sdk';

/**
 * Which project ids mean the same project. The registry can give a project a new id once and keeps the old one in
 * `formerIds`, while flow keeps ids it stored before (execution records, paused runs, source `projects` options, connected
 * workers): every comparison of two project ids goes through this class, never `===` alone.
 *
 * Removed (soft-deleted) projects are looked at after the live ones. An id the registry does not know stays as it is.
 * The registry is read on every question about two different ids (a change is seen at once); an unreadable registry throws
 * the SDK error, which names the file and the fix.
 */
export class ProjectIdentity {
	constructor(private readonly registryDir: string) {}

	/** Over the registry the project CLI uses for `env`. */
	static fromEnv(env: NodeJS.ProcessEnv): ProjectIdentity {
		return new ProjectIdentity(defaultRegistryDir(env));
	}

	/** The current id of the project that has, or had, this id; the id itself when no project did. */
	canonical(id: string): string {
		return this.find(id)?.id ?? id;
	}

	/** Every id that means the same project as `id`, `id` included: one registry read to filter many records. */
	idsOf(id: string): ReadonlySet<string> {
		const project = this.find(id);
		return new Set(project === undefined ? [id] : [id, project.id, ...(project.formerIds ?? [])]);
	}

	same(first: string, second: string): boolean {
		return first === second || this.idsOf(first).has(second);
	}

	includes(ids: readonly string[], id: string): boolean {
		if (ids.includes(id)) {
			return true;
		}
		const wanted = this.idsOf(id);
		return ids.some(candidate => wanted.has(candidate));
	}

	private find(id: string): Project | undefined {
		const live = findProjectById(loadRegistry(this.registryDir), id);
		if (live !== undefined) {
			return live;
		}
		const removed = loadDeleted(this.registryDir).projects;
		return (
			removed.find(project => project.id === id) ??
			removed.find(project => (project.formerIds ?? []).includes(id))
		);
	}
}
