import { FLOW_ACTION_SLOT_ACCEPTS, FLOW_EXPOSED_SLOTS, FLOW_PROJECT_SLOTS, FLOW_PROJECT_SLOT_ACCEPTS } from 'flow-core';
import { removeTempDirectory } from 'flow-core/testing';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// The platform, not our own tests, must refuse a contribution whose root $type the slot does not accept: this runs the
// real `app-core-cli check` (the checker `package` and the load use) on throwaway contributors against the real manifest.
const packageDir = join(dirname(fileURLToPath(import.meta.url)), '../..');
const cliBundle = join(packageDir, '../../node_modules/@wadeck-app/app-core-cli/dist/cli.bundle.js');
const installedModules = join(packageDir, '../../node_modules');
// What the build of the provider copy resolves (dsl-renderer, dsl-ui): a real node_modules folder (a link is refused at the
// module root) holding a link to these.
const LINKED_INSTALLS = ['@wadeck-app'];
// The keys of the contract of the flow-chart components the contributors name, one list per type. The stub below mirrors
// them: the real component of the flow-chart module is not reachable from this module (flow-core is the only shared code).
const FLOW_CHART_KNOWN_KEYS = {
	FlowChartLink: ['executionId', 'flowId', 'target'],
	FlowGraph: ['executionId', 'flowId'],
};
// Created in beforeAll, not at import: an import without a run (filtered, collected only) must not leave a directory.
let WORK_DIR: string;
let providerDir: string;
let flowChartDir: string;
// The links that let the provider copy resolve its dependencies (junction on Windows, symlink elsewhere); removed as links, before the recursive removal.
const installLinks: string[] = [];
const STUB_BACKEND = 'export default function () {}\n';

function runCli(args: string[], cwd: string) {
	const result = spawnSync(process.execPath, [cliBundle, ...args], {
		cwd,
		encoding: 'utf8',
		env: { ...process.env, BUNDLE_VERSION: '0.0.0-dev' },
	});
	return { status: result.status, output: `${result.stdout}${result.stderr}` };
}

/** A contributor module whose views are `{ file: yaml }`, one contribution per entry, all to `slot`. */
function makeContributor(name: string, slot: string, views: Record<string, string>): string {
	const dir = join(WORK_DIR, name);
	mkdirSync(join(dir, 'src/dsl-views'), { recursive: true });
	for (const [file, yaml] of Object.entries(views)) writeFileSync(join(dir, 'src/dsl-views', file), yaml);
	const extensionPoints = Object.keys(views).map(file => ({
		kind: 'widget',
		slot,
		label: file,
		view: { type: 'path', value: `./src/dsl-views/${file}` },
	}));
	writeFileSync(
		join(dir, 'manifest.json'),
		JSON.stringify({ id: name, requires: { flow: '*', 'flow-chart': '*' }, extensionPoints })
	);
	writeFileSync(
		join(dir, 'package.json'),
		JSON.stringify({
			name: `app-module-${name}`,
			version: '0.0.0',
			private: true,
			files: ['dist-module'],
			dependencies: { 'app-module-flow': '*' },
		})
	);
	mkdirSync(join(dir, 'src/backend'), { recursive: true });
	writeFileSync(join(dir, 'src/backend/index.ts'), STUB_BACKEND);
	writeFileSync(join(dir, '.gitignore'), 'dist-module\n');
	return dir;
}

function checkContributor(dir: string) {
	return runCli(
		['check', dir, '--link', `app-module-flow=${providerDir}`, '--link', `flow-chart=${flowChartDir}`],
		packageDir
	);
}

/**
 * Packages a throwaway copy of the flow module (real manifest and views, stub backend: the check reads neither the
 * backend nor the components). `package` resolves dsl-renderer and dsl-ui from the module directory, and a copy under
 * the OS temp directory has no node_modules above it: links to the repository install give it that.
 */
function packageProviderCopy(): void {
	mkdirSync(join(providerDir, 'src/backend'), { recursive: true });
	cpSync(join(packageDir, 'manifest.json'), join(providerDir, 'manifest.json'));
	cpSync(join(packageDir, 'package.json'), join(providerDir, 'package.json'));
	cpSync(join(packageDir, 'src/dsl-views'), join(providerDir, 'src/dsl-views'), { recursive: true });
	writeFileSync(join(providerDir, 'src/backend/index.ts'), STUB_BACKEND);
	// The manifest declares a dslLib, so the check wants the entry; an empty registry keeps the copy free of the markdown dependencies.
	mkdirSync(join(providerDir, 'src/dsl-components'), { recursive: true });
	writeFileSync(join(providerDir, 'src/dsl-components/index.ts'), 'export default [];\n');
	writeFileSync(join(providerDir, '.gitignore'), 'dist-module\n');
	mkdirSync(join(providerDir, 'node_modules'), { recursive: true });
	for (const name of LINKED_INSTALLS) {
		const installLink = join(providerDir, 'node_modules', name);
		symlinkSync(join(installedModules, name), installLink, 'junction');
		installLinks.push(installLink);
	}
	const packaged = runCli(['package', '.'], providerDir);
	if (packaged.status !== 0) {
		throw new Error(`Could not package a copy of the flow module for the refusal test:\n${packaged.output}`);
	}
}

/**
 * The smallest module `--link` accepts as a built provider: dist-module/manifest.json (id, version, backend path and one extension point: the built schema requires them) and
 * dist-module/dsl-lib/known-keys.json, the file the check reads to judge the keys of `flow-chart:<Type>`. It mirrors the
 * contract of the real components (FLOW_CHART_KNOWN_KEYS), nothing else of the module.
 */
function writeFlowChartStub(): void {
	mkdirSync(join(flowChartDir, 'dist-module/dsl-lib'), { recursive: true });
	writeFileSync(
		join(flowChartDir, 'dist-module/manifest.json'),
		JSON.stringify({
			id: 'flow-chart',
			version: '0.0.0',
			backendEntryPath: './api-backend/backend.cjs',
			extensionPoints: [
				{
					kind: 'widget',
					slot: 'flow:execution-links',
					label: 'stub',
					view: { type: 'path', value: './dsl-frontend/stub.json' },
				},
			],
		})
	);
	const knownKeys = Object.fromEntries(
		Object.entries(FLOW_CHART_KNOWN_KEYS).map(([type, keys]) => [
			type,
			{ knownKeys: keys, category: 'atomic', uses: [] },
		])
	);
	writeFileSync(join(flowChartDir, 'dist-module/dsl-lib/known-keys.json'), JSON.stringify(knownKeys));
}

beforeAll(() => {
	WORK_DIR = mkdtempSync(join(tmpdir(), 'flow-slot-refusal-'));
	providerDir = join(WORK_DIR, 'provider');
	flowChartDir = join(WORK_DIR, 'flow-chart');
	if (!existsSync(cliBundle)) {
		throw new Error(`app-core-cli is not installed at ${cliBundle}: run "npm install" at the repository root.`);
	}
	if (!existsSync(join(installedModules, '@wadeck-app/dsl-renderer'))) {
		throw new Error(
			`The repository dependencies are not installed at ${installedModules}: run "npm install" at the repository root.`
		);
	}
	packageProviderCopy();
	writeFlowChartStub();
	// A real `app-core-cli package` run: under a loaded machine it can exceed the 10 s default hook timeout (measured: the full suite failed with "Hook timed out in 10000ms"), hence the 120 s.
}, 120_000);

function isLink(path: string): boolean {
	try {
		return lstatSync(path).isSymbolicLink();
	} catch {
		return false;
	}
}

// The checker runs with the package as cwd, not inside WORK_DIR. Measured: with the contributor dir as cwd the last one
// survived 3 runs out of 7 (EPERM, cause of the lock not identified); with the package as cwd, 0 out of 6+.
afterAll(() => {
	// unlink on a link (symlink, or junction on Windows: lstat reports both as symbolic links) removes the link only, never the
	// repository install it points to; the directory removal fails on a Linux symlink (ENOTDIR). Never recurse through a link.
	for (const link of installLinks) {
		if (!isLink(link)) {
			if (existsSync(link))
				throw new Error(`${link} was created as a link by this test but is not one: not removing it.`);
			continue;
		}
		unlinkSync(link);
		if (isLink(link))
			throw new Error(`Could not remove the link ${link}: remove it by hand before the temp folder.`);
	}
	if (WORK_DIR !== undefined) removeTempDirectory(WORK_DIR);
});

describe('the platform refuses a contribution outside the action-slot contract', () => {
	const slots = Object.keys(FLOW_EXPOSED_SLOTS);

	it.each(slots)(
		'on flow:%s, for a free-form root, a page-sized root, a restylable button and a foreign component',
		slot => {
			const dir = makeContributor(`refused-${slot}`, `flow:${slot}`, {
				'text.yaml': '$type: Text\nlabel: hi\n',
				'graph.yaml': '$type: flow-chart:FlowGraph\nexecutionId: x\n',
				'button.yaml': '$type: ButtonLink\nto: /x\nlabel: Hi\nvariant: primary\nsize: md\n',
				'stack.yaml': '$type: HorizontalStack\nitems: []\n',
			});
			const { status, output } = checkContributor(dir);
			expect(status, output).not.toBe(0);
			const accepted = FLOW_ACTION_SLOT_ACCEPTS.join(', ');
			for (const root of ['Text', 'flow-chart:FlowGraph', 'ButtonLink', 'HorizontalStack']) {
				expect(output).toContain(`contributes a "${root}" to "flow:${slot}", which accepts only: ${accepted}`);
			}
		}
	);

	it.each(slots)('and accepts the contract component on flow:%s (the check is not refusing everything)', slot => {
		const dir = makeContributor(`accepted-${slot}`, `flow:${slot}`, {
			'link.yaml': '$type: flow-chart:FlowChartLink\ntarget: index\n',
		});
		const { status, output } = checkContributor(dir);
		expect(status, output).toBe(0);
	});

	// `accepts` only looks at the ROOT $type. The style is protected by the key check against the known keys of the
	// component (the renderer ignores a key outside its contract, so the check reports it as an error).
	it('refuses the keys outside the contract of an accepted root, not through `accepts`', () => {
		const dir = makeContributor('restyled', 'flow:execution-actions', {
			'link.yaml': '$type: flow-chart:FlowChartLink\ntarget: index\nvariant: primary\nclassName: x\n',
		});
		const { status, output } = checkContributor(dir);
		expect(status, output).not.toBe(0);
		expect(output).toContain('unknown key "variant"');
		expect(output).toContain('unknown key "className"');
		expect(output).toContain('Known keys: executionId, flowId, target');
		expect(output).not.toContain('which accepts only');
	});
});

describe('the project slots accept built-in link-like DSL types only', () => {
	const slots = Object.keys(FLOW_PROJECT_SLOTS);
	const cases = slots.flatMap(slot => FLOW_PROJECT_SLOT_ACCEPTS.map(type => [slot, type] as const));

	it.each(slots)('on flow:%s, the platform refuses a flow-chart button and a layout root', slot => {
		const dir = makeContributor(`refused-project-${slot}`, `flow:${slot}`, {
			'chart.yaml': '$type: flow-chart:FlowChartLink\ntarget: index\n',
			'stack.yaml': '$type: HorizontalStack\nitems: []\n',
		});
		const { status, output } = checkContributor(dir);
		expect(status, output).not.toBe(0);
		const accepted = FLOW_PROJECT_SLOT_ACCEPTS.join(', ');
		for (const root of ['flow-chart:FlowChartLink', 'HorizontalStack']) {
			expect(output).toContain(`contributes a "${root}" to "flow:${slot}", which accepts only: ${accepted}`);
		}
	});

	// A valid node of each type: the module check knows the keys of the dsl-ui components (Link and Badge link with `href`,
	// IconButton has no link key at all and is named by `aria-label`), so a made-up `to`/`label` is reported as an unknown key.
	function acceptedRootYaml(type: string): string {
		switch (type) {
			case 'IconButton':
				return `$type: IconButton\nicon: plus\naria-label: Project\n`;
			case 'ButtonLink':
				return `$type: ButtonLink\nlabel: Project\nto: /modules/project/p/a1b2c3d4\n`;
			case 'Badge':
			case 'Link':
				return `$type: ${type}\nlabel: Project\nhref: /modules/project/p/a1b2c3d4\n`;
			default:
				throw new Error(`no accepted-root fixture for the type "${type}": add it here`);
		}
	}

	it.each(cases)('on flow:%s, accepts a %s root', (slot, type) => {
		const dir = makeContributor(`accepted-project-${slot}-${type}`, `flow:${slot}`, {
			'node.yaml': acceptedRootYaml(type),
		});
		const { status, output } = checkContributor(dir);
		expect(status, output).toBe(0);
	});
});
