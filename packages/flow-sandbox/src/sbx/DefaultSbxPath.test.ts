import * as path from 'node:path';
import { describe, expect, it } from 'vitest';

import { defaultSbxPath, requireDefaultSbxPath } from '../../scripts/live/DefaultSbxPath.mjs';

const LOCAL_APP_DATA = path.win32.join('C:', 'Users', 'me', 'AppData', 'Local');
const WINDOWS_DEFAULT = path.win32.join(LOCAL_APP_DATA, 'DockerSandboxes', 'bin', 'sbx.exe');

function files(...existing: string[]): (candidate: string) => boolean {
	return candidate => existing.includes(candidate);
}

describe('defaultSbxPath (the sbx the dev and live scripts use)', () => {
	it('SBX_PATH wins on every platform, without being checked', () => {
		for (const platform of ['win32', 'linux', 'darwin'] as const) {
			expect(defaultSbxPath({ env: { SBX_PATH: '/custom/sbx' }, platform, fileExists: files() })).toBe(
				'/custom/sbx'
			);
		}
	});

	it('on Windows keeps the Docker Sandboxes install directory when it holds sbx.exe', () => {
		const env = { LOCALAPPDATA: LOCAL_APP_DATA };
		expect(defaultSbxPath({ env, platform: 'win32', fileExists: files(WINDOWS_DEFAULT) })).toBe(WINDOWS_DEFAULT);
	});

	it('on a POSIX host finds sbx on PATH and returns its full path (a bare name is not accepted by SBX_PATH)', () => {
		const env = { PATH: '/usr/local/bin:/usr/bin' };
		expect(defaultSbxPath({ env, platform: 'linux', fileExists: files('/usr/bin/sbx') })).toBe('/usr/bin/sbx');
	});

	it('on a POSIX host never looks for the Windows install directory', () => {
		const env = { LOCALAPPDATA: LOCAL_APP_DATA, PATH: '/usr/bin' };
		expect(defaultSbxPath({ env, platform: 'darwin', fileExists: files(WINDOWS_DEFAULT) })).toBeUndefined();
	});

	it('is undefined when no sbx is found', () => {
		expect(defaultSbxPath({ env: { PATH: '/usr/bin' }, platform: 'linux', fileExists: files() })).toBeUndefined();
	});

	it('requireDefaultSbxPath fails with where it looked and how to fix it, on a POSIX host too', () => {
		expect(() =>
			requireDefaultSbxPath({ env: { PATH: '/usr/bin' }, platform: 'linux', fileExists: files() })
		).toThrow(/sbx was not found on PATH.*SBX_PATH/s);
	});
});
