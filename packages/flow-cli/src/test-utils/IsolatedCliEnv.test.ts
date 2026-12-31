import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { DEAD_APP_CORE_PORT, type IsolatedCliEnv, UNREACHABLE_REGISTRY, createIsolatedCliEnv } from './IsolatedCliEnv';

describe('createIsolatedCliEnv', () => {
	let iso: IsolatedCliEnv | undefined;
	const saved = { ...process.env };

	afterEach(() => {
		iso?.cleanup();
		iso = undefined;
		for (const key of Object.keys(process.env)) {
			if (!(key in saved)) {
				delete process.env[key];
			}
		}
		Object.assign(process.env, saved);
	});

	it('points every home / config / npm location into the throwaway tree and the registry at nothing', () => {
		iso = createIsolatedCliEnv();
		const { env } = iso;
		for (const key of [
			'FLOW_CONFIG_DIR',
			'XDG_CONFIG_HOME',
			'HOME',
			'USERPROFILE',
			'APPDATA',
			// A spawned CLI that starts a daemon writes its launcher script to os.tmpdir() (TEMP/TMP on Windows, TMPDIR elsewhere).
			'TEMP',
			'TMP',
			'TMPDIR',
			'NPM_CONFIG_PREFIX',
			'NPM_CONFIG_CACHE',
			'NPM_CONFIG_USERCONFIG',
		]) {
			const value = env[key];
			expect(value, key).toBeDefined();
			expect(value?.startsWith(iso.root), `${key}=${value}`).toBe(true);
		}
		expect(env['NPM_CONFIG_REGISTRY']).toBe(UNREACHABLE_REGISTRY);
		expect(env['HOME']).not.toBe(homedir());
	});

	it('strips leaked UPDATER_*, LAUNCHER_* and npm_config_* variables from the parent, whatever their case', () => {
		process.env['UPDATER_FORCE'] = '1';
		process.env['LAUNCHER_BUNDLE_OVERRIDE'] = '/real/flow.cjs';
		process.env['npm_config_prefix'] = '/real/prefix';
		iso = createIsolatedCliEnv();
		expect(iso.env['UPDATER_FORCE']).toBeUndefined();
		expect(iso.env['LAUNCHER_BUNDLE_OVERRIDE']).toBeUndefined();
		expect(iso.env['npm_config_prefix']).toBeUndefined();
		expect(iso.env['NPM_CONFIG_PREFIX']).toBe(iso.npmPrefix);
	});

	it('switches the queue events off, so a spawned daemon never declares events to the real queue', () => {
		iso = createIsolatedCliEnv();
		expect(iso.env['FLOW_QUEUE_EVENTS']).toBe('0');
	});

	it('does not let the parent shell turn the queue events back on', () => {
		process.env['FLOW_QUEUE_EVENTS'] = '1';
		iso = createIsolatedCliEnv();
		expect(iso.env['FLOW_QUEUE_EVENTS']).toBe('0');
	});

	it('keeps the queue events on only when the test asks for it (it must then point at a fake queue)', () => {
		iso = createIsolatedCliEnv({ queueEvents: true });
		expect(iso.env['FLOW_QUEUE_EVENTS']).toBe('1');
	});

	it('applies extra entries last', () => {
		iso = createIsolatedCliEnv({ extra: { UPDATER_FORCE: '1' } });
		expect(iso.env['UPDATER_FORCE']).toBe('1');
	});
});

describe('createIsolatedCliEnv app-core registration', () => {
	const saved = { ...process.env };
	let iso: IsolatedCliEnv | undefined;

	afterEach(() => {
		iso?.cleanup();
		iso = undefined;
		for (const key of Object.keys(process.env)) {
			if (!(key in saved)) {
				delete process.env[key];
			}
		}
		Object.assign(process.env, saved);
	});

	// A daemon started from a source checkout registers its dev modules with app-core: the SDK targets
	// APP_CORE_PORT (else the port of the profile: dev 4860 by default, prod 4850) and APP_CORE_CONFIG_DIR (else the
	// config dir of the profile: ~/.config/app-core-dev by default, ~/.config/app-core for prod).
	it('cannot reach the real app-core: private config dir that does not exist, and a port nothing listens on', () => {
		process.env['APP_CORE_PORT'] = '4850';
		process.env['APP_CORE_CONFIG_DIR'] = 'C:/real/app-core';
		iso = createIsolatedCliEnv();
		expect(iso.env['APP_CORE_CONFIG_DIR']?.startsWith(iso.root)).toBe(true);
		expect(existsSync(iso.env['APP_CORE_CONFIG_DIR'] as string)).toBe(false);
		expect(iso.env['APP_CORE_PORT']).toBe(DEAD_APP_CORE_PORT);
		expect(DEAD_APP_CORE_PORT).not.toBe('4850');
	});

	// APP_CORE_PROFILE picks the instance (dev or prod) the SDK targets when no port or dir is set: a leaked one must not reach the child.
	it('does not pass the profile of the parent shell on to the child', () => {
		process.env['APP_CORE_PROFILE'] = 'prod';
		iso = createIsolatedCliEnv();
		expect(iso.env['APP_CORE_PROFILE']).toBeUndefined();
	});

	it('lets the caller opt back in through `extra` (a test against a FAKE app-core)', () => {
		iso = createIsolatedCliEnv({ extra: { APP_CORE_PORT: '54321' } });
		expect(iso.env['APP_CORE_PORT']).toBe('54321');
	});
});

describe('createIsolatedCliEnv daemon port', () => {
	const saved = process.env['FLOW_DAEMON_PORT'];
	afterEach(() => {
		if (saved === undefined) delete process.env['FLOW_DAEMON_PORT'];
		else process.env['FLOW_DAEMON_PORT'] = saved;
	});

	// A daemon of a test must never take a port of the range where the user's daemon runs.
	it('lets the OS pick the daemon port, whatever the parent shell says, unless the caller overrides it', () => {
		process.env['FLOW_DAEMON_PORT'] = '47823';
		const iso = createIsolatedCliEnv();
		const overridden = createIsolatedCliEnv({ extra: { FLOW_DAEMON_PORT: '51234' } });
		try {
			expect(iso.env['FLOW_DAEMON_PORT']).toBe('0');
			expect(overridden.env['FLOW_DAEMON_PORT']).toBe('51234');
		} finally {
			iso.cleanup();
			overridden.cleanup();
		}
	});
});

describe('createIsolatedCliEnv on macOS', () => {
	it('puts a fake launchctl first on PATH', () => {
		const isolation = createIsolatedCliEnv({ platform: 'darwin' });
		try {
			const binDir = join(isolation.root, 'fake-bin');
			expect(isolation.env['PATH']?.startsWith(binDir)).toBe(true);
			expect(readFileSync(join(binDir, 'launchctl'), 'utf8')).toContain('echo Aqua');
		} finally {
			isolation.cleanup();
		}
	});
});
