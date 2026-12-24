import { writePortFile } from '@wadeck-app/singleton-daemon-kit';
import { removeTempDirectory } from 'flow-core/testing';
import { EventEmitter } from 'node:events';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { armLauncherScriptLeakGuard } from '../../test-utils/LauncherScriptLeakGuard';
import { spawnDaemonBackground } from './DaemonBackgroundSpawner';

const harness = vi.hoisted(() => ({ spawn: vi.fn(), tmpdirOverride: null as string | null }));
vi.mock('node:child_process', () => ({ spawn: harness.spawn }));
// On Windows the direct-spawn path writes its launcher script to os.tmpdir(): keep it inside the test directory.
vi.mock('node:os', async importOriginal => {
	const actual = await importOriginal<typeof import('node:os')>();
	return { ...actual, tmpdir: () => harness.tmpdirOverride ?? actual.tmpdir() };
});

armLauncherScriptLeakGuard();

let dir: string;
beforeEach(() => {
	harness.spawn.mockReset();
	harness.tmpdirOverride = null;
	dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flow-spawner-mac-'));
	harness.tmpdirOverride = dir;
});
afterEach(() => {
	removeTempDirectory(dir);
});

const clock = () => {
	let nowMs = 0;
	return {
		now: () => nowMs,
		sleep: (ms: number) => {
			nowMs += ms;
			return Promise.resolve();
		},
	};
};

function fakeJob(session: string, order: string[], trigger?: () => Promise<void>) {
	return {
		sessionName: () => {
			order.push('sessionName');
			return Promise.resolve(session);
		},
		trigger:
			trigger ??
			(async () => {
				order.push('trigger');
				await writePortFile(dir, 1234, process.pid);
			}),
	};
}

describe('spawnDaemonBackground on macOS', () => {
	it('outside Aqua: triggers the orch job and does not spawn', async () => {
		const order: string[] = [];
		const started = await spawnDaemonBackground(dir, 2000, {
			...clock(),
			platform: 'darwin',
			macOrchDaemonJob: fakeJob('Background', order),
		});
		expect(started).toBe(true);
		expect(order).toEqual(['sessionName', 'trigger']);
		expect(harness.spawn).not.toHaveBeenCalled();
	});

	it('in Aqua: spawns directly, the orch job is not used', async () => {
		const order: string[] = [];
		harness.spawn.mockImplementation(() => {
			void writePortFile(dir, 1234, process.pid);
			return Object.assign(new EventEmitter(), { unref: () => undefined, pid: 4242 });
		});
		await spawnDaemonBackground(dir, 2000, { platform: 'darwin', macOrchDaemonJob: fakeJob('Aqua', order) });
		expect(order).toEqual(['sessionName']);
		expect(harness.spawn).toHaveBeenCalledTimes(1);
	});

	it('propagates a missing job error and never falls back to a direct spawn', async () => {
		const order: string[] = [];
		const job = fakeJob('Background', order, () => Promise.reject(new Error("The orch job 'flow-daemon' does not exist. Create it once: orch add ...")));
		await expect(spawnDaemonBackground(dir, 2000, { ...clock(), platform: 'darwin', macOrchDaemonJob: job })).rejects.toThrow(
			/orch add/
		);
		expect(harness.spawn).not.toHaveBeenCalled();
	});

	it('does not touch the orch job on other platforms', async () => {
		const order: string[] = [];
		harness.spawn.mockImplementation(() => {
			void writePortFile(dir, 1234, process.pid);
			return Object.assign(new EventEmitter(), { unref: () => undefined, pid: 4242 });
		});
		await spawnDaemonBackground(dir, 2000, { platform: 'linux', macOrchDaemonJob: fakeJob('Background', order) });
		expect(order).toEqual([]);
		expect(harness.spawn).toHaveBeenCalledTimes(1);
	});
});
