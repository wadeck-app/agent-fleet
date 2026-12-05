import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import {
	type LeftoverProbe,
	leftoverPlatformPackageWarnings,
	scanLeftoverPlatformPackages,
	unreadableLeftoverWarnings,
} from './LeftoverPlatformPackages';

const scope = join('/g', 'node_modules', '@wadeck-app');

describe('scanLeftoverPlatformPackages', () => {
	it('finds nothing next to a single-package install', () => {
		expect(scanLeftoverPlatformPackages(scope, () => 'absent')).toEqual({ found: [], unreadable: [] });
	});

	it('finds an old platform package installed on its own, with its path', () => {
		const present = new Set([join(scope, 'flow-cli-darwin-arm64')]);
		const probe: LeftoverProbe = path => (present.has(path) ? 'present' : 'absent');
		expect(scanLeftoverPlatformPackages(scope, probe)).toEqual({
			found: [{ name: '@wadeck-app/flow-cli-darwin-arm64', path: join(scope, 'flow-cli-darwin-arm64') }],
			unreadable: [],
		});
	});

	it('looks at every platform the old releases shipped', () => {
		expect(scanLeftoverPlatformPackages(scope, () => 'present').found.map(item => item.name)).toEqual([
			'@wadeck-app/flow-cli-win32-x64',
			'@wadeck-app/flow-cli-darwin-arm64',
			'@wadeck-app/flow-cli-linux-x64',
		]);
	});

	it('reports a path it could not look at instead of reading it as absent', () => {
		const probe: LeftoverProbe = path =>
			path === join(scope, 'flow-cli-linux-x64') ? { unreadable: 'EACCES: permission denied' } : 'absent';
		expect(scanLeftoverPlatformPackages(scope, probe)).toEqual({
			found: [],
			unreadable: [{ path: join(scope, 'flow-cli-linux-x64'), reason: 'EACCES: permission denied' }],
		});
	});

	it('checks the real file system by default: a missing folder is absent, not an error', () => {
		expect(scanLeftoverPlatformPackages(join('/definitely', 'not', 'there'))).toEqual({
			found: [],
			unreadable: [],
		});
	});
});

describe('leftoverPlatformPackageWarnings', () => {
	it('names the package, its path and the exact command that removes it', () => {
		const [line] = leftoverPlatformPackageWarnings([{ name: '@wadeck-app/flow-cli-darwin-arm64', path: '/g/x' }]);
		expect(line).toContain('@wadeck-app/flow-cli-darwin-arm64 is still installed at /g/x');
		expect(line).toContain('Fix: npm uninstall -g @wadeck-app/flow-cli-darwin-arm64');
	});

	it('says nothing when there is nothing', () => {
		expect(leftoverPlatformPackageWarnings([])).toEqual([]);
	});
});

describe('unreadableLeftoverWarnings', () => {
	it('names the path, the reason and what to do', () => {
		const [line] = unreadableLeftoverWarnings([{ path: '/g/x', reason: 'EACCES: permission denied' }]);
		expect(line).toContain('could not check /g/x');
		expect(line).toContain('EACCES: permission denied');
		expect(line).toContain('Fix:');
	});

	it('says nothing when every path could be read', () => {
		expect(unreadableLeftoverWarnings([])).toEqual([]);
	});
});
