import { describe, expect, it } from 'vitest';

import { type RemoteAction, RemoteCommandLine } from './RemoteCommandLine.js';
import { buildRemoteManifest, formatRemoteManifest } from './RemoteManifest.js';

// Turns a typed template of the machine (`<label:type>`) into a regex accepting exactly the values of the types the manifest uses.
function templateToRegex(template: string): RegExp {
	const NAME_DOT = '[A-Za-z0-9_](?:[A-Za-z0-9_.-]*[A-Za-z0-9_-])?';
	const source = template
		.replace(/[.*+?^${}()|[\]\\]/g, character => `\\${character}`)
		.replace(/<[a-z]+:name\\\(dot\\\)>/g, `(?:${NAME_DOT})`)
		.replace(/<[a-z]+:int\\\(\d+,\d+\\\)>/g, '(?:0|[1-9][0-9]{0,9})')
		.replace(/<[a-z]+:duration\\\(\d+,\d+\\\)>/g, '(?:[1-9][0-9]{0,9}[smhd])')
		.replace(/<[a-z]+:enum\\\(([^)]*)\\\)>/g, (_whole, words: string) => `(?:${words.split('\\|').join('|')})`);
	return new RegExp(`^${source}$`);
}

function covered(command: string): string[] {
	return buildRemoteManifest()
		.entries.filter(entry => templateToRegex(entry.text).test(command))
		.map(entry => entry.id);
}

describe('RemoteManifest', () => {
	it('matches the machine contract: v 1, unique ids [a-z0-9-]{1,40}, printable ASCII text up to 512, a reason, 1 to 50 entries', () => {
		const manifest = buildRemoteManifest();
		expect(manifest.v).toBe(1);
		expect(manifest.entries.length).toBeGreaterThanOrEqual(1);
		expect(manifest.entries.length).toBeLessThanOrEqual(50);
		const ids = manifest.entries.map(entry => entry.id);
		expect(new Set(ids).size).toBe(ids.length);
		for (const entry of manifest.entries) {
			expect(entry.id).toMatch(/^[a-z0-9-]{1,40}$/);
			expect(entry.text).toMatch(/^[\x20-\x7e]{1,512}$/);
			expect(entry.why.length).toBeGreaterThan(0);
		}
	});

	it('prints one JSON document and nothing else', () => {
		const printed = formatRemoteManifest();
		expect(printed.endsWith('\n')).toBe(true);
		expect(JSON.parse(printed)).toEqual(buildRemoteManifest());
	});

	// Each case is a command flow remote really sends: if the grammar of RemoteCommandLine changes, the manifest must follow.
	const cases: ReadonlyArray<[string, RemoteAction]> = [
		['status', { kind: 'status' }],
		['history', { kind: 'history' }],
		['history -n', { kind: 'history', limit: '20' }],
		['history -n --offset', { kind: 'history', limit: '20', offset: '40' }],
		['history --status', { kind: 'history', status: 'failed' }],
		['history --flow', { kind: 'history', flow: 'build.image' }],
		['history -n --flow', { kind: 'history', limit: '5', flow: 'build-image' }],
		['show', { kind: 'show', flowId: 'build-image' }],
		['versions', { kind: 'versions', flowId: 'build-image' }],
		['run -p', { kind: 'run', ref: 'build-image', inputs: [], project: 'todo', wait: false }],
		[
			'run -p --wait --timeout',
			{ kind: 'run', ref: 'build-image', inputs: [], project: 'todo', wait: true, timeout: '30m' },
		],
	];

	it.each(cases)('has exactly one entry for the command of "flow remote %s"', (_label, action) => {
		const { command } = RemoteCommandLine.build({ machine: 'laptop', action });
		expect(covered(command), `no single entry covers: ${command}`).toHaveLength(1);
	});

	it('lists the read of the image build result, and the exact build entry only for a given project', () => {
		expect(buildRemoteManifest().entries.map(entry => entry.id)).not.toContain('sandbox-image-build');
		const withProject = buildRemoteManifest({ project: 'todo' });
		expect(withProject.entries.map(entry => entry.id)).toEqual(
			expect.arrayContaining(['sandbox-image-result', 'sandbox-image-build'])
		);
		expect(withProject.entries.find(entry => entry.id === 'sandbox-image-build')?.text).toBe(
			'flow run "$(npm root -g)/@wadeck-app/flow-cli/sandbox-image/build-sandbox-image.yml" -p todo'
		);
	});

	it('refuses a project name outside the machine name charset instead of building an entry from it', () => {
		expect(() => buildRemoteManifest({ project: 'to do; rm' })).toThrow(/--project/);
	});
});
