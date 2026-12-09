import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { AppModuleStagingError, pruneStagedAppModules, stageAppModule } from './AppModuleStaging';

let root: string;
let packageDir: string;
let stageInto: string;

function writeModule(version: string | undefined, extra = 'backend body'): string {
	fs.mkdirSync(path.join(packageDir, 'api-backend'), { recursive: true });
	fs.writeFileSync(path.join(packageDir, 'api-backend', 'backend.cjs'), extra);
	const manifest = path.join(packageDir, 'manifest.json');
	fs.writeFileSync(manifest, JSON.stringify(version === undefined ? { id: 'flow' } : { id: 'flow', version }));
	return manifest;
}

beforeEach(() => {
	root = fs.mkdtempSync(path.join(os.tmpdir(), 'flow-staging-'));
	packageDir = path.join(root, 'package', 'app-module');
	stageInto = path.join(root, 'config', 'app-module', 'flow');
});

afterEach(() => {
	fs.rmSync(root, { recursive: true, force: true });
});

describe('stageAppModule', () => {
	it('copies the whole module folder to <stageInto>/<manifest version>/ and returns the manifest of the copy', () => {
		const manifest = writeModule('2026.12.9-1170-cb89e352');

		const staged = stageAppModule(manifest, stageInto);

		expect(staged).toBe(path.join(stageInto, '2026.12.9-1170-cb89e352', 'manifest.json'));
		expect(fs.readFileSync(path.join(path.dirname(staged), 'api-backend', 'backend.cjs'), 'utf8')).toBe(
			'backend body'
		);
		expect(fs.readdirSync(stageInto)).toEqual(['2026.12.9-1170-cb89e352']);
	});

	it('keeps an existing copy of the same version as it is (idempotent, nothing is rewritten)', () => {
		const manifest = writeModule('1.0.0', 'first');
		const first = stageAppModule(manifest, stageInto);
		fs.writeFileSync(path.join(packageDir, 'api-backend', 'backend.cjs'), 'second');

		expect(stageAppModule(manifest, stageInto)).toBe(first);
		expect(fs.readFileSync(path.join(path.dirname(first), 'api-backend', 'backend.cjs'), 'utf8')).toBe('first');
	});

	it('leaves no partial folder behind after a copy', () => {
		stageAppModule(writeModule('1.0.0'), stageInto);
		expect(fs.readdirSync(stageInto).filter(name => name.includes('.partial-'))).toEqual([]);
	});

	it('refuses a manifest without a version, naming the file and what to do', () => {
		const manifest = writeModule(undefined);
		expect(() => stageAppModule(manifest, stageInto)).toThrow(AppModuleStagingError);
		expect(() => stageAppModule(manifest, stageInto)).toThrow(/no usable "version".*not a packaged app-module/);
		expect(fs.existsSync(stageInto)).toBe(false);
	});

	it('refuses a version that could escape the folder (path separators, dots only)', () => {
		expect(() => stageAppModule(writeModule('../evil'), stageInto)).toThrow(/no usable "version"/);
		expect(() => stageAppModule(writeModule('a/b'), stageInto)).toThrow(/no usable "version"/);
	});

	it('names the reinstall command when the manifest is missing', () => {
		expect(() => stageAppModule(path.join(packageDir, 'manifest.json'), stageInto)).toThrow(
			/npm install -g @wadeck-app\/flow-cli/
		);
	});
});

describe('pruneStagedAppModules', () => {
	function stage(version: string): string {
		return stageAppModule(writeModule(version), stageInto);
	}

	it('deletes every other version and keeps the one app-core now serves', () => {
		stage('1.0.0');
		stage('1.1.0');
		const kept = stage('1.2.0');

		const result = pruneStagedAppModules(stageInto, kept);

		expect(result).toEqual({ kept: '1.2.0', notDeleted: [] });
		expect(fs.readdirSync(stageInto)).toEqual(['1.2.0']);
	});

	it('keeps a recent partial copy (another run may be copying) and deletes an old one', () => {
		const kept = stage('1.0.0');
		const recent = path.join(stageInto, '2.0.0.partial-111');
		const old = path.join(stageInto, '2.0.0.partial-222');
		fs.mkdirSync(recent);
		fs.mkdirSync(old);
		const twoHoursAgo = new Date(Date.now() - 2 * 60 * 60 * 1000);
		fs.utimesSync(old, twoHoursAgo, twoHoursAgo);

		pruneStagedAppModules(stageInto, kept);

		expect(fs.readdirSync(stageInto).sort()).toEqual(['1.0.0', '2.0.0.partial-111']);
	});

	it('does nothing when the folder does not exist', () => {
		expect(
			pruneStagedAppModules(path.join(root, 'absent'), path.join(root, 'absent', '1.0.0', 'manifest.json'))
		).toEqual({
			kept: '1.0.0',
			notDeleted: [],
		});
	});
});
