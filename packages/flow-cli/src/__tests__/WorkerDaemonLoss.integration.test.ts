import { removeTempDirectory } from 'flow-core/testing';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { WebSocketServer } from 'ws';

// Source run through tsx: the tsc output of this package does not resolve its workspace imports under plain node
const packageDir = path.resolve(fileURLToPath(import.meta.url), '../../..');
const workerSource = path.join(packageDir, 'src/worker/Worker.ts');

function isAlive(pid: number): boolean {
	try {
		process.kill(pid, 0);
		return true;
	} catch {
		return false;
	}
}

describe('Worker losing its daemon', () => {
	it('ends the process of the running step', async () => {
		const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'worker-loss-')));
		const pidFile = path.join(dir, 'pid');
		const server = new WebSocketServer({ host: '127.0.0.1', port: 0 });
		await once(server, 'listening');
		const { port } = server.address() as { port: number };
		const connected = once(server, 'connection');
		const worker = spawn(process.execPath, ['--import', 'tsx', workerSource], {
			cwd: packageDir,
			env: { ...process.env, FLOW_WS_PORT: String(port) },
			stdio: 'ignore',
			windowsHide: true,
		});
		const workerExited = once(worker, 'exit');
		const [socket] = await connected;

		const script = `node -e "require('fs').writeFileSync('pid', String(process.pid)); setTimeout(() => {}, 30000)"`;
		socket.send(
			JSON.stringify({
				type: 'assign',
				assignmentId: 'a1',
				stepId: 's1',
				stepConfig: { id: 's1', name: 'S1', type: 'script', shell: 'bash', script },
				executionContext: {
					executionId: 'e1',
					inputs: {},
					stepOutputs: {},
					stepMeta: {},
					workspaceDir: dir,
					outputsDir: path.join(dir, 'outputs'),
					cwd: dir,
				},
			})
		);
		const pid = await vi.waitFor(
			() => {
				const value = Number(fs.readFileSync(pidFile, 'utf8'));
				expect(value).toBeGreaterThan(0);
				return value;
			},
			{ timeout: 20_000 }
		);

		socket.close();

		await workerExited;
		await vi.waitFor(() => expect(isAlive(pid)).toBe(false), { timeout: 5_000 });
		server.close();
		removeTempDirectory(dir);
	}, 40_000);
});
