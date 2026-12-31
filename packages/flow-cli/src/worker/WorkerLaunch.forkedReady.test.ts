import { execSync } from 'node:child_process';
import * as fs from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
	WORKER_FEATURE_HOST_TOOLS,
	WORKER_FEATURE_PROJECT_ID,
	WORKER_FEATURE_SECRETS,
	WORKER_FEATURE_SUB_STEP_SESSION_RESUME,
	WORKER_FEATURE_WORKER_LOGS,
} from '../ipc/Protocol.js';
import { buildForkedWorkerReady } from './WorkerLaunch.js';

vi.mock('node:fs');
vi.mock('node:child_process');

// The Windows variables the lookups read, so the mocked platform behaves the same on every host.
const WINDOWS_ENV = { SystemRoot: 'C:\\Windows', ProgramFiles: 'C:\\Program Files' };

describe('buildForkedWorkerReady', () => {
	let originalPlatform: PropertyDescriptor | undefined;

	beforeEach(() => {
		vi.stubEnv('ProgramFiles', WINDOWS_ENV.ProgramFiles);
		originalPlatform = Object.getOwnPropertyDescriptor(process, 'platform');
		Object.defineProperty(process, 'platform', { value: 'win32', configurable: true });
	});

	afterEach(() => {
		if (originalPlatform) Object.defineProperty(process, 'platform', originalPlatform);
		vi.restoreAllMocks();
		vi.unstubAllEnvs();
	});

	it('declares the shells the forked worker can run, so a `shell:` step can be routed to it', () => {
		vi.mocked(fs.existsSync).mockImplementation(
			p => p === 'C:\\Program Files\\Git\\usr\\bin\\bash.exe' || p === 'C:\\Windows\\System32\\cmd.exe'
		);
		vi.mocked(execSync).mockImplementation(() => {
			throw new Error('not found');
		});

		const ready = buildForkedWorkerReady(WINDOWS_ENV, 4242);

		expect(ready.pid).toBe(4242);
		expect(ready.shellCapabilities).toEqual(['bash', 'cmd']);
	});

	it('declares the protocol features of this build', () => {
		vi.mocked(fs.existsSync).mockReturnValue(false);
		vi.mocked(execSync).mockImplementation(() => {
			throw new Error('not found');
		});

		const ready = buildForkedWorkerReady(WINDOWS_ENV, 1);

		expect(ready.features).toEqual([
			WORKER_FEATURE_SUB_STEP_SESSION_RESUME,
			WORKER_FEATURE_SECRETS,
			WORKER_FEATURE_PROJECT_ID,
			WORKER_FEATURE_HOST_TOOLS,
			// Declared by every worker; the daemon never enables it for one it forked (it captures that output itself).
			WORKER_FEATURE_WORKER_LOGS,
		]);
		expect(ready.shellCapabilities).toEqual([]);
	});
});
