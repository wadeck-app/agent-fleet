// The sbx executable the dev and live scripts use when nothing is configured. Plain JavaScript (no TypeScript import) so
// scripts/CaptureSbxFixtures.mjs can run it with bare node. The product itself uses src/sbx/SbxBinaryLocator.ts.
import fs from 'node:fs';
import path from 'node:path';

function isFile(candidate) {
	try {
		return fs.statSync(candidate).isFile();
	} catch {
		return false;
	}
}

/**
 * Order: SBX_PATH (returned as given, never checked), on Windows the Docker Sandboxes install directory
 * (DockerSandboxes/bin/sbx.exe under LOCALAPPDATA), then `sbx` on PATH. Always a full path (SBX_PATH does not accept a bare name),
 * or undefined when nothing is found.
 */
export function defaultSbxPath({ env = process.env, platform = process.platform, fileExists = isFile } = {}) {
	if (env.SBX_PATH !== undefined && env.SBX_PATH !== '') return env.SBX_PATH;
	const windows = platform === 'win32';
	const pathApi = windows ? path.win32 : path.posix;
	if (windows && env.LOCALAPPDATA) {
		const installed = pathApi.join(env.LOCALAPPDATA, 'DockerSandboxes', 'bin', 'sbx.exe');
		if (fileExists(installed)) return installed;
	}
	const names = windows ? ['sbx.exe', 'sbx.cmd', 'sbx.bat'] : ['sbx'];
	for (const directory of (env.PATH ?? env.Path ?? '').split(pathApi.delimiter).filter(entry => entry !== '')) {
		for (const name of names) {
			const candidate = pathApi.join(directory, name);
			if (fileExists(candidate)) return candidate;
		}
	}
	return undefined;
}

/** Same, but a missing sbx stops the script with the fix. */
export function requireDefaultSbxPath(options) {
	const found = defaultSbxPath(options);
	if (found === undefined) {
		throw new Error(
			'sbx was not found on PATH' +
				((options?.platform ?? process.platform) === 'win32'
					? ' or in the DockerSandboxes/bin folder of LOCALAPPDATA'
					: '') +
				'. Install it or set SBX_PATH to the full path of the sbx executable.'
		);
	}
	return found;
}
