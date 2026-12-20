import { FLOW_ACTION_SLOT_ACCEPTS, FLOW_EXPOSED_SLOTS, FLOW_PROJECT_SLOTS, FLOW_PROJECT_SLOT_ACCEPTS } from 'flow-core';
import { removeTempDirectory } from 'flow-core/testing';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// The platform, not our own tests, must refuse a contribution whose root $type the slot does not accept: this runs the
// real `app-core-cli check` (the checker `package` and the load use) on throwaway contributors against the real manifest.
const packageDir = join(dirname(fileURLToPath(import.meta.url)), '../..');
const cliBundle = join(packageDir, '../../node_modules/@wadeck-app/app-core-cli/dist/cli.bundle.js');
const flowChartSourceDir = join(packageDir, '../app-module-flow-chart');
const installedModules = join(packageDir, '../../node_modules');
// What the build of the modules resolves: a real node_modules folder (a link is refused at the module root) holding links to these.
const LINKED_INSTALLS = ['@wadeck-app', '@xyflow', 'dagre', 'flow-core', 'react', 'react-dom', 'react-router-dom'];
// Created in beforeAll, not at import: an import without a run (filtered, collected only) must not leave a directory.
let WORK_DIR: string;
let providerDir: string;
let flowChartDir: string;
// The junctions that let the temp copies resolve their dependencies; removed as links, before the recursive removal.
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
 * Packages a throwaway copy of a real module (manifest, package.json and `copied` folders; the backend is a stub, the
 * check reads none). `package` resolves dsl-renderer, dsl-ui and the module dependencies from the module directory, and a copy under
 * the OS temp directory has no node_modules above it: a junction to the repository install gives it that.
 */
function packageCopy(
	sourceDir: string,
	copyDir: string,
	copied: string[],
	componentsRegistry: string | undefined,
	links: string[] = []
): void {
	mkdirSync(join(copyDir, 'src/backend'), { recursive: true });
	cpSync(join(sourceDir, 'manifest.json'), join(copyDir, 'manifest.json'));
	cpSync(join(sourceDir, 'package.json'), join(copyDir, 'package.json'));
	for (const folder of copied) {
		cpSync(join(sourceDir, folder), join(copyDir, folder), {
			recursive: true,
			filter: source => !/\.test\.tsx?$/.test(source),
		});
	}
	writeFileSync(join(copyDir, 'src/backend/index.ts'), STUB_BACKEND);
	if (componentsRegistry !== undefined) {
		mkdirSync(join(copyDir, 'src/dsl-components'), { recursive: true });
		writeFileSync(join(copyDir, 'src/dsl-components/index.ts'), componentsRegistry);
	}
	writeFileSync(join(copyDir, '.gitignore'), 'dist-module\n');
	mkdirSync(join(copyDir, 'node_modules'), { recursive: true });
	for (const name of LINKED_INSTALLS) {
		const installLink = join(copyDir, 'node_modules', name);
		symlinkSync(join(installedModules, name), installLink, 'junction');
		installLinks.push(installLink);
	}
	const packaged = runCli(['package', '.', ...links.flatMap(link => ['--link', link])], copyDir);
	if (packaged.status !== 0) {
		throw new Error(
			`Could not package a copy of ${sourceDir} for the refusal test (the contributor checks link it as a built module):\n${packaged.output}`
		);
	}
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
	// The real manifest and views of the flow module. The manifest declares a dslLib, so the check wants the entry; an
	// empty registry keeps the copy free of the markdown dependencies.
	packageCopy(packageDir, providerDir, ['src/dsl-views'], 'export default [];\n');
	// The real flow-chart module, built here: the check reads its known keys, and nothing may rely on a build in the repository.
	packageCopy(
		flowChartSourceDir,
		flowChartDir,
		['src/commons', 'src/dsl-components', 'src/dsl-forks', 'src/dsl-views'],
		undefined,
		[`flow=${providerDir}`]
	);
	// Two real `app-core-cli package` runs: under a loaded machine they exceed the 10 s default hook timeout (measured: the full suite failed with "Hook timed out in 10000ms").
}, 120_000);

// The checker runs with the package as cwd, not inside WORK_DIR. Measured: with the contributor dir as cwd the last one
// survived 3 runs out of 7 (EPERM, cause of the lock not identified); with the package as cwd, 0 out of 6+.
afterAll(() => {
	// Removing a junction with rmdir deletes the link only, never the repository install it points to.
	for (const link of installLinks) if (existsSync(link)) rmdirSync(link);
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
