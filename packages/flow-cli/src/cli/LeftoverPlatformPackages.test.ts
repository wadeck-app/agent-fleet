import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { findLeftoverPlatformPackages, leftoverPlatformPackageWarnings } from './LeftoverPlatformPackages';

const scope = join('/g', 'node_modules', '@wadeck-app');

describe('findLeftoverPlatformPackages', () => {
	it('finds nothing next to a single-package install', () => {
		expect(findLeftoverPlatformPackages(scope, () => false)).toEqual([]);
	});

	it('finds an old platform package installed on its own, with its path', () => {
		const present = new Set([join(scope, 'flow-cli-darwin-arm64')]);
		expect(findLeftoverPlatformPackages(scope, path => present.has(path))).toEqual([
			{ name: '@wadeck-app/flow-cli-darwin-arm64', path: join(scope, 'flow-cli-darwin-arm64') },
		]);
	});

	it('looks at every platform the old releases shipped', () => {
		expect(findLeftoverPlatformPackages(scope, () => true).map(item => item.name)).toEqual([
			'@wadeck-app/flow-cli-win32-x64',
			'@wadeck-app/flow-cli-darwin-arm64',
			'@wadeck-app/flow-cli-linux-x64',
		]);
	});

	it('checks the real file system by default', () => {
		expect(findLeftoverPlatformPackages(join('/definitely', 'not', 'there'))).toEqual([]);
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
