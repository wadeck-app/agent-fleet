import {
	FLOW_ACTION_SLOT_ACCEPTS,
	FLOW_APP_MODULE_ID,
	FLOW_EXPOSED_SLOTS,
	FLOW_PAGE_PATHS,
	FLOW_PROJECT_SLOTS,
} from 'flow-core';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { satisfies } from 'semver';
import { describe, expect, it } from 'vitest';

const packageDir = join(dirname(fileURLToPath(import.meta.url)), '../..');
interface FigureDeclaration {
	route: string;
	field?: string;
	refreshSeconds?: number;
}

const manifest = JSON.parse(readFileSync(join(packageDir, 'manifest.json'), 'utf8')) as {
	id?: string;
	version?: unknown;
	backendEntryPath?: unknown;
	requires?: unknown;
	optionalRequires?: Record<string, string>;
	dslLib?: { shared?: Record<string, string> };
	expose?: { slots?: Record<string, { accepts: string[] }> };
	extensionPoints: {
		kind: string;
		slot: string;
		label?: string;
		path?: string;
		tab?: { group: string; label: string; order: number; count?: FigureDeclaration };
		count?: FigureDeclaration;
		view: { type: string; value: string };
	}[];
};

describe('manifest.json (source manifest of the app-core-cli layout)', () => {
	it('declares the id the module is registered under: app-core refuses a manifest without it', () => {
		expect(manifest.id).toBe(FLOW_APP_MODULE_ID);
	});

	it('holds neither version nor backendEntryPath: `app-core-cli package` stamps the first and fixes the second', () => {
		expect(manifest).not.toHaveProperty('version');
		expect(manifest).not.toHaveProperty('backendEntryPath');
	});

	it('declares a dslLib (LogStream, RunList, RunBars) with the shared ranges it was built against', () => {
		expect(Object.keys(manifest.dslLib?.shared ?? {}).sort()).toEqual([
			'@wadeck-app/dsl-renderer',
			'@wadeck-app/dsl-ui',
			'react',
			'react-router-dom',
		]);
		expect(existsSync(join(packageDir, 'src/dsl-components/index.ts'))).toBe(true);
	});

	// app-core checks these ranges against the build-info.json of its SERVER and refuses the whole module when it is
	// older ("built for ... but the shell provides"). 2026.11.29-429 is the first shell build these modules were tested with that has dsl-ui CopyButton, ResizeHandle and Markdown `maxChars` (422, served before, has none of them). 2026.11.6-307 added HorizontalStack `wrap`, 2026.10.26-290 the central date
	// formatter (DateFormatProvider, useDateFormat, DateText) these components call. The range ends in "-0" on purpose:
	// semver ranks the numeric prerelease "429" BELOW any alphanumeric one such as "428-a8a6cc98" (CI stamps
	// <build>-<hash>), so ">=2026.11.29-429" or "^2026.11.29-429" would accept the older builds of that day.
	it.each(['@wadeck-app/dsl-ui', '@wadeck-app/dsl-renderer'])(
		'%s accepts the server build and refuses older shells',
		name => {
			const range = manifest.dslLib?.shared?.[name] ?? '';
			expect(satisfies('2026.11.29-429-4bd534a8', range, { includePrerelease: true })).toBe(true);
			expect(satisfies('2026.11.29-430-abcdef12', range, { includePrerelease: true })).toBe(true);
			expect(satisfies('2026.11.30-1-abcdef12', range, { includePrerelease: true })).toBe(true);
			expect(satisfies('2026.11.29-428-abcdef12', range, { includePrerelease: true })).toBe(false);
			expect(satisfies('2026.11.29-422-ba105b9c', range, { includePrerelease: true })).toBe(false);
			expect(satisfies('2026.11.6-307-0136621b', range, { includePrerelease: true })).toBe(false);
			expect(satisfies('2026.10.26-295-e3eadd21', range, { includePrerelease: true })).toBe(false);
			expect(satisfies('2026.10.26-290-52b6493c', range, { includePrerelease: true })).toBe(false);
			expect(satisfies('2026.10.26-289-a8a6cc98', range, { includePrerelease: true })).toBe(false);
			expect(satisfies('2026.10.26-279-33f64eeb', range, { includePrerelease: true })).toBe(false);
			expect(satisfies('2026.10.24-153-308eef77', range, { includePrerelease: true })).toBe(false);
			expect(satisfies('2026.10.18-101-b2ef217e', range, { includePrerelease: true })).toBe(false);
		}
	);

	it('references every view as ./src/dsl-views/<file> and each of them exists', () => {
		const paths = manifest.extensionPoints.map(point => point.view.value);
		expect(paths.length).toBeGreaterThan(0);
		for (const path of paths) {
			expect(path).toMatch(/^\.\/src\/dsl-views\/[\w.-]+\.ya?ml$/);
			expect(existsSync(join(packageDir, path))).toBe(true);
		}
	});

	it('offers the executions, workers, logs and plugins pages in the nav, the detail pages as routes and a dashboard widget', () => {
		const summary = manifest.extensionPoints.map(p => `${p.kind}:${p.slot}:${p.path ?? ''}`);
		expect(summary).toEqual(
			expect.arrayContaining([
				'page:nav:/executions',
				'page:route:/executions/:id',
				'page:route:/executions/:id/logs',
				'page:nav:/workers',
				'page:route:/workers/:workerId',
				'page:nav:/logs',
				'page:nav:/plugins',
				'page:route:/plugins/:id',
				'widget:dashboard:',
			])
		);
	});

	it('names its route pages, for the breadcrumb', () => {
		const labels = manifest.extensionPoints.filter(p => p.slot === 'route').map(p => `${p.path}=${p.label}`);
		expect(labels.sort()).toEqual([
			'/executions/:id/logs=Logs',
			'/executions/:id=Execution',
			'/plugins/:id=Plugin',
			'/workers/:workerId=Worker',
		]);
	});

	// Tabs under the breadcrumb (app-core `tab`): both pages take the same :params (id) and the group name is what
	// flow-chart joins as "flow:execution" (its own manifest test holds that side).
	it('makes the execution detail and its logs the Summary and Logs tabs of the group "execution"', () => {
		const tabs = Object.fromEntries(manifest.extensionPoints.filter(p => p.tab).map(p => [p.path, p.tab]));
		expect(tabs).toEqual({
			'/executions/:id': { group: 'execution', label: 'Summary', order: 10 },
			'/executions/:id/logs': {
				group: 'execution',
				label: 'Logs',
				order: 20,
				count: { route: '/executions/:id/logs/count', field: 'count', label: 'log lines' },
			},
		});
	});

	// App-core "figures next to entries": the shell GETs /api/modules/flow<route> and shows the number as a pill.
	it('shows a figure next to the Executions (running) and Workers (connected) menu entries and the Logs tab (log lines)', () => {
		const counts = Object.fromEntries(
			manifest.extensionPoints
				.map(p => [p.path, p.count ?? p.tab?.count] as const)
				.filter(([, count]) => count !== undefined)
		);
		expect(counts).toEqual({
			'/executions': {
				route: '/executions/count/running',
				field: 'count',
				refreshSeconds: 60,
				label: 'running executions',
			},
			'/workers': { route: '/workers/count', field: 'count', refreshSeconds: 60, label: 'connected workers' },
			'/executions/:id/logs': { route: '/executions/:id/logs/count', field: 'count', label: 'log lines' },
		});
	});

	it('gives no tab to /plugins/:id: it is alone', () => {
		const plugin = manifest.extensionPoints.find(p => p.path === '/plugins/:id');
		expect(plugin).toBeDefined();
		expect(plugin).not.toHaveProperty('tab');
	});

	it('declares exactly the pages of flow-core FLOW_PAGE_PATHS, the contract the modules linking to them are tested against', () => {
		const pages = manifest.extensionPoints.filter(p => p.kind === 'page').map(p => p.path!);
		expect([...pages].sort()).toEqual([...FLOW_PAGE_PATHS].sort());
	});

	describe('extension slots other modules can fill', () => {
		const slots = manifest.expose?.slots ?? {};

		it('exposes exactly the slots of flow-core FLOW_EXPOSED_SLOTS, the contract the modules filling them are tested against', () => {
			const contract = { ...FLOW_EXPOSED_SLOTS, ...FLOW_PROJECT_SLOTS };
			expect(Object.keys(slots).sort()).toEqual(Object.keys(contract).sort());
			for (const [name, accepts] of Object.entries(contract)) {
				expect([...(slots[name]?.accepts ?? [])].sort(), `slot ${name}`).toEqual([...accepts].sort());
			}
		});

		it('accepts only the action-slot contract roots (the one component whose style is fixed), or the project link on the project slots, never a free-form component', () => {
			for (const [name, slot] of Object.entries(slots)) {
				expect(slot.accepts, `slot ${name}`).toEqual([
					...(FLOW_PROJECT_SLOTS[name] ?? FLOW_ACTION_SLOT_ACCEPTS),
				]);
			}
		});

		it('requires no other module: flow works with no contributor installed', () => {
			expect(manifest.requires).toBeUndefined();
		});

		it('declares the project module as an optional dependency: the project page asks only the modules that declare it', () => {
			expect(manifest.optionalRequires).toEqual({ project: '*' });
			expect(manifest.requires).toBeUndefined();
		});

		it('never depends on the project module: the project slots name built-in types only, flow loads without it', () => {
			expect(JSON.stringify(manifest.requires ?? {})).not.toContain('project');
			const packageJson = JSON.parse(readFileSync(join(packageDir, 'package.json'), 'utf8')) as Record<
				string,
				Record<string, string> | undefined
			>;
			const names = ['dependencies', 'devDependencies', 'peerDependencies'].flatMap(key =>
				Object.keys(packageJson[key] ?? {})
			);
			expect(names.filter(name => name.includes('project'))).toEqual([]);
			for (const accepts of Object.values(manifest.expose?.slots ?? {})) {
				expect(JSON.stringify(accepts)).not.toContain('project');
			}
		});
	});
});
