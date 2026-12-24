import { writePortFile } from '@wadeck-app/singleton-daemon-kit';
import { removeTempDirectory } from 'flow-core/testing';
import * as fs from 'node:fs';
import * as http from 'node:http';
import type * as net from 'node:net';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { printDaemonPid, runStatusCommand, runStopCommand } from './DaemonLifecycleCommands';

const daemon = vi.hoisted(() => ({ isRunning: vi.fn(), version: vi.fn() }));
const orch = vi.hoisted(() => ({ detect: vi.fn() }));
// The real detection runs `orch show flow-daemon`: a test must never depend on the orchestrator of the machine it runs on.
vi.mock('../../daemon/OrchSupervision.js', () => ({ detectOrchSupervision: orch.detect }));
const SUPERVISED = { jobId: 'flow-daemon', keepDownCommand: 'orch kill flow-daemon (...)' };
vi.mock('flow-core', async importOriginal => ({
	...(await importOriginal<typeof import('flow-core')>()),
	createRemoteDaemonClient: () => ({ isRunning: daemon.isRunning, version: daemon.version }),
}));

let dir: string;
let out: string[];
let err: string[];
const servers: http.Server[] = [];

beforeEach(() => {
	dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flow-lifecycle-'));
	out = [];
	err = [];
	orch.detect.mockReset();
	orch.detect.mockResolvedValue(null);
	vi.spyOn(process.stdout, 'write').mockImplementation(text => {
		out.push(String(text));
		return true;
	});
	vi.spyOn(process.stderr, 'write').mockImplementation(text => {
		err.push(String(text));
		return true;
	});
	vi.spyOn(process, 'exit').mockImplementation(code => {
		throw new Error(`exit ${String(code)}`);
	});
});

async function closeServers(): Promise<void> {
	await Promise.all(servers.splice(0).map(s => new Promise<void>(resolve => s.close(() => resolve()))));
}

afterEach(async () => {
	vi.restoreAllMocks();
	daemon.isRunning.mockReset();
	daemon.version.mockReset();
	await closeServers();
	removeTempDirectory(dir);
});

const errno = (code: string, message = 'x'): Error => Object.assign(new Error(message), { code });

async function publishDaemon(handler: http.RequestListener): Promise<void> {
	const server = http.createServer(handler);
	servers.push(server);
	await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
	await writePortFile(dir, (server.address() as net.AddressInfo).port, process.pid);
	fs.writeFileSync(path.join(dir, 'health_token'), 'tok');
}

describe('flow stop', () => {
	it('says the daemon is not running, exit 2, when there is no port file', async () => {
		await expect(runStopCommand(dir)).rejects.toThrow('exit 2');
		expect(out.join('')).toContain('daemon not running');
	});

	it('stops a running daemon', async () => {
		await publishDaemon((_req, res) => res.end('ok'));
		await runStopCommand(dir);
		expect(out.join('')).toContain('[ok] daemon stopped');
	});

	it('says one line when an orch job restarts the daemon, with the command that keeps it down', async () => {
		orch.detect.mockResolvedValue(SUPERVISED);
		await publishDaemon((_req, res) => res.end('ok'));
		await runStopCommand(dir);
		expect(out.join('')).toContain(
			'[note] supervised by orch job flow-daemon: it restarts at once; to keep it down: orch kill flow-daemon'
		);
	});

	it('warns, and still reports the stop, when the supervision cannot be determined', async () => {
		orch.detect.mockRejectedValue(new Error('orch exploded'));
		await publishDaemon((_req, res) => res.end('ok'));
		await runStopCommand(dir);
		expect(out.join('')).toContain('[ok] daemon stopped');
		expect(err.join('')).toContain('cannot tell whether orch supervises the daemon: orch exploded');
	});

	it('treats a daemon that hangs up on the quit request as not running, exit 2', async () => {
		await publishDaemon(req => req.socket.destroy());
		await expect(runStopCommand(dir)).rejects.toThrow('exit 2');
		expect(out.join('') + err.join('')).toContain('daemon not running');
	});

	it('treats a refused connection (stale port file) as not running, exit 2', async () => {
		await publishDaemon((_req, res) => res.end('ok'));
		await closeServers();
		await expect(runStopCommand(dir)).rejects.toThrow('exit 2');
		expect(out.join('') + err.join('')).toContain('daemon not running');
	});
});

describe('flow status', () => {
	it('reports stopped when no daemon is serving, including a closing one', async () => {
		daemon.isRunning.mockRejectedValue(errno('ECONNRESET', 'socket hang up'));
		await runStatusCommand(dir, false);
		expect(out.join('')).toBe('[flow] stopped\n');
	});

	it('reports a daemon that fails for another reason with the cause, exit 1', async () => {
		daemon.isRunning.mockRejectedValue(new Error('health check exploded'));
		await expect(runStatusCommand(dir, false)).rejects.toThrow('exit 1');
		expect(err.join('')).toContain('health check exploded');
		expect(err.join('')).toContain('flow logs');
	});

	it('prints the cause on stderr when only the version query fails, and still reports running', async () => {
		daemon.isRunning.mockResolvedValue(true);
		daemon.version.mockRejectedValue(new Error('version exploded'));
		await runStatusCommand(dir, false);
		expect(out.join('')).toContain('running (version query failed)');
		expect(err.join('')).toContain('version exploded');
	});

	it('shows "supervised by orch" in the text and the JSON when an orch job keeps the daemon up', async () => {
		orch.detect.mockResolvedValue(SUPERVISED);
		daemon.isRunning.mockResolvedValue(true);
		daemon.version.mockResolvedValue({ version: '1.2.3', pid: 42 });
		await runStatusCommand(dir, false);
		expect(out.join('')).toBe('[flow] running  pid=42  version=1.2.3  supervised by orch job flow-daemon\n');
		out.length = 0;
		await runStatusCommand(dir, true);
		expect(JSON.parse(out.join(''))).toEqual({
			running: true,
			version: '1.2.3',
			pid: 42,
			supervisedBy: 'orch job flow-daemon',
		});
	});

	it('prints the running state as JSON', async () => {
		daemon.isRunning.mockResolvedValue(true);
		daemon.version.mockResolvedValue({ version: '1.2.3', pid: 42 });
		await runStatusCommand(dir, true);
		expect(JSON.parse(out.join(''))).toEqual({ running: true, version: '1.2.3', pid: 42 });
	});

	const OLD = '2026.12.6-1167-cf5ab342';
	const NEW = '2026.12.6-1168-73250108';

	it('warns on stderr when the daemon runs another release than the installed one, naming the restart', async () => {
		daemon.isRunning.mockResolvedValue(true);
		daemon.version.mockResolvedValue({ version: OLD, pid: 42 });
		await runStatusCommand(dir, false, NEW);
		expect(out.join('')).toBe(`[flow] running  pid=42  version=${OLD}\n`);
		expect(err.join('')).toContain(`The daemon runs ${OLD} but the installed flow is ${NEW}`);
		expect(err.join('')).toContain('flow stop, then flow start');
	});

	it('adds installedVersion and stale to the JSON only when the versions differ', async () => {
		daemon.isRunning.mockResolvedValue(true);
		daemon.version.mockResolvedValue({ version: OLD, pid: 42 });
		await runStatusCommand(dir, true, NEW);
		expect(JSON.parse(out.join(''))).toEqual({
			running: true,
			version: OLD,
			pid: 42,
			installedVersion: NEW,
			stale: true,
		});
	});

	it('says nothing when the daemon runs the installed release', async () => {
		daemon.isRunning.mockResolvedValue(true);
		daemon.version.mockResolvedValue({ version: NEW, pid: 42 });
		await runStatusCommand(dir, false, NEW);
		expect(err.join('')).toBe('');
	});

	it('says nothing for a dev build (no release version to compare)', async () => {
		daemon.isRunning.mockResolvedValue(true);
		daemon.version.mockResolvedValue({ version: '0.0.0-dev', pid: 42 });
		await runStatusCommand(dir, false, NEW);
		expect(err.join('')).toBe('');
	});
});

describe('flow --pid', () => {
	it('prints the pid', async () => {
		daemon.version.mockResolvedValue({ version: '1', pid: 7 });
		await printDaemonPid(dir);
		expect(out.join('')).toBe('pid=7\n');
	});

	it('says not running, exit 2, when no daemon is serving', async () => {
		daemon.version.mockRejectedValue(errno('EPIPE'));
		await expect(printDaemonPid(dir)).rejects.toThrow('exit 2');
		expect(out.join('')).toContain('daemon not running');
	});

	it('prints the cause, exit 1, for any other failure', async () => {
		daemon.version.mockRejectedValue(new Error('version exploded'));
		await expect(printDaemonPid(dir)).rejects.toThrow('exit 1');
		expect(err.join('')).toContain('version exploded');
	});
});
