import type { Project } from '@wadeck-app/project-sdk';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { createTempDirectory } from './TempDirectory.js';

/**
 * A temporary project registry written by hand, for projects with `formerIds` (no SDK mutation creates them).
 * Removed with the temp directory at the end of the test.
 */
export class ProjectRegistryFixture {
	readonly registryDir: string;

	constructor() {
		this.registryDir = join(createTempDirectory('flow-project-registry-'), 'project');
		mkdirSync(this.registryDir);
	}

	/** Writes `registry.json` (live) and `deleted_projects.json` (removed). */
	write(live: ProjectFixtureEntry[], removed: ProjectFixtureEntry[] = []): this {
		this.save('registry.json', live.map(toProject));
		this.save(
			'deleted_projects.json',
			removed.map(entry => ({ ...toProject(entry), deletedAt: '2026-12-01T00:00:00.000Z' }))
		);
		return this;
	}

	private save(file: string, projects: Project[]): void {
		writeFileSync(join(this.registryDir, file), JSON.stringify({ schemaVersion: 1, projects }));
	}
}

export interface ProjectFixtureEntry {
	id: string;
	name: string;
	formerIds?: string[];
}

function toProject(entry: ProjectFixtureEntry): Project {
	return { ...entry, aliases: [], paths: [], createdAt: '2026-01-01T00:00:00.000Z' };
}
