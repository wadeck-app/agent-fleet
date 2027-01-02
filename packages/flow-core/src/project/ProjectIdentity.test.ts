import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { filterExecutions } from '../history/ExecutionFilter.js';
import { ProjectRegistryFixture } from '../testing/ProjectRegistryFixture.js';
import { makeExec } from '../testing/makeExec.js';
import { ProjectIdentity } from './ProjectIdentity.js';
import { createRegistryProjectLookup, projectLabelOf } from './ProjectLabel.js';
import { createRegistryProjectFinder } from './ProjectRegistryFinder.js';

const NOW = 'aaaaaaaa';
const FORMER = '11111111';
const OTHER = 'bbbbbbbb';
const GONE = 'cccccccc';
const GONE_FORMER = '33333333';

function registry(): ProjectRegistryFixture {
	return new ProjectRegistryFixture().write(
		[
			{ id: NOW, name: 'shop', formerIds: [FORMER] },
			{ id: OTHER, name: 'blog' },
		],
		[{ id: GONE, name: 'old', formerIds: [GONE_FORMER] }]
	);
}

describe('ProjectIdentity', () => {
	it('gives the current id for a former one, live or removed, and keeps an unknown id', () => {
		const identity = new ProjectIdentity(registry().registryDir);

		expect(identity.canonical(FORMER)).toBe(NOW);
		expect(identity.canonical(NOW)).toBe(NOW);
		expect(identity.canonical(GONE_FORMER)).toBe(GONE);
		expect(identity.canonical('deadbeef')).toBe('deadbeef');
	});

	it('treats a former and a current id as the same project, in both directions', () => {
		const identity = new ProjectIdentity(registry().registryDir);

		expect(identity.same(FORMER, NOW)).toBe(true);
		expect(identity.same(NOW, FORMER)).toBe(true);
		expect(identity.same(FORMER, OTHER)).toBe(false);
		expect(identity.includes([OTHER, FORMER], NOW)).toBe(true);
		expect(identity.includes([NOW], FORMER)).toBe(true);
		expect(identity.includes([OTHER], FORMER)).toBe(false);
	});

	it('throws, not answers "different", when the registry cannot be read and the ids differ', () => {
		const fixture = registry();
		writeFileSync(join(fixture.registryDir, 'registry.json'), '{ not json');

		expect(() => new ProjectIdentity(fixture.registryDir).same(FORMER, NOW)).toThrow(/registry\.json/);
	});
});

describe('former project ids in history, labels and the finder', () => {
	const records = [
		makeExec({ executionId: 'e1', projectId: FORMER }),
		makeExec({ executionId: 'e2', projectId: NOW }),
		makeExec({ executionId: 'e3', projectId: OTHER }),
	];

	it('filters by the current or a former id alike', () => {
		const identity = new ProjectIdentity(registry().registryDir);

		for (const projectId of [NOW, FORMER]) {
			expect(filterExecutions(records, { projectId }, identity).items.map(e => e.executionId)).toEqual([
				'e1',
				'e2',
			]);
		}
	});

	it('refuses to filter by project without an identity', () => {
		expect(() => filterExecutions(records, { projectId: NOW })).toThrow(/projectIdentity/);
	});

	it('names a record with a former id with the current id', () => {
		const lookup = createRegistryProjectLookup(registry().registryDir);

		expect(projectLabelOf({ projectId: FORMER }, lookup)).toBe(`shop (${NOW})`);
		expect(projectLabelOf({ projectId: GONE_FORMER }, lookup)).toBe(`old (${GONE}, removed)`);
	});

	it('finds a project by a former id', () => {
		const finder = createRegistryProjectFinder(registry().registryDir);

		expect(finder(FORMER)).toMatchObject({ kind: 'live', name: 'shop' });
		expect(finder(GONE_FORMER)).toMatchObject({ kind: 'removed', name: 'old' });
	});
});
