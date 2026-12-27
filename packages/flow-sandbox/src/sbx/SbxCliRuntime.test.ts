import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';

import { SandboxError } from '../common/SandboxError';
import type { CreateSandboxRequest } from '../SandboxRuntime';
import type { SbxCliRuntime, SbxCliRuntimeOptions } from './SbxCliRuntime';
import { rejection } from '../testing/checks/ExpectedFailures';
import { MOCK_SBX_PATH, MockSbxHarness } from '../testing/sbx-support/MockSbxHarness';
import { RecordingSandboxLog } from '../testing/doubles/RecordingSandboxLog';

// Every call of the mock is a real child process (about 50 ms each): a test spends them on one sandbox that goes
// through a whole sequence, and the invalid-argument cases (refused before any process starts) share one runtime.
// The tests are independent (each has its own mock state directory), so they run concurrently.

/** The `onTestFinished` of the test context: concurrent tests must not share a global afterEach. */
type Finish = (cleanup: () => void) => void;

interface World {
	harness: MockSbxHarness;
	runtime: SbxCliRuntime;
	workspace: string;
	meta: string;
}

function world(onTestFinished: Finish, scenario?: string, options: SbxCliRuntimeOptions = {}): World {
	const harness = new MockSbxHarness(scenario);
	onTestFinished(() => harness.dispose());
	return {
		harness,
		runtime: harness.runtime(options),
		workspace: harness.makeDirectory('ws-'),
		meta: harness.makeDirectory('meta-'),
	};
}

function createRequest(
	workspace: string,
	meta: string,
	overrides: Partial<CreateSandboxRequest> = {}
): CreateSandboxRequest {
	return {
		name: 'box-1',
		agent: 'shell',
		mounts: [{ hostPath: workspace }, { hostPath: meta }],
		cpus: 2,
		memory: '2g',
		...overrides,
	};
}

/** A world whose runtime already created `box-1`. */
async function boxed(onTestFinished: Finish, scenario?: string, options: SbxCliRuntimeOptions = {}): Promise<World> {
	const created = world(onTestFinished, scenario, options);
	await created.runtime.create(createRequest(created.workspace, created.meta));
	return created;
}

describe('SbxCliRuntime create', () => {
	it.concurrent(
		'builds the exact command line, always passes --cpus and -m, and reports a duplicate name and a failing sbx with the fix',
		async ({ onTestFinished }) => {
			const { harness, runtime, workspace, meta } = world(onTestFinished);
			await runtime.create(
				createRequest(workspace, meta, {
					image: 'flow-sandbox:poc',
					pull: 'never',
					mounts: [{ hostPath: workspace }, { hostPath: meta, readOnly: true }],
				})
			);

			const calls = harness.callsWithVerb('create');
			expect(calls).toHaveLength(1);
			expect(calls[0]?.argv).toEqual([
				'create',
				'--name',
				'box-1',
				'--cpus',
				'2',
				'-m',
				'2g',
				'-t',
				'flow-sandbox:poc',
				'--pull',
				'never',
				'shell',
				workspace,
				`${meta}:ro`,
			]);

			// sbx would fall back to 20 CPUs and half of the RAM without the explicit limits.
			await runtime.create(createRequest(workspace, meta, { name: 'box-2', cpus: 3, memory: '1G' }));
			expect(harness.state().sandboxes['box-2']).toMatchObject({ cpus: 3, memory: '1g', memory_mib: 1024 });
			expect(harness.callsWithVerb('create')[1]?.argv).toEqual(
				expect.arrayContaining(['--cpus', '3', '-m', '1g'])
			);

			const duplicate = await rejection(runtime.create(createRequest(workspace, meta)));
			expect(duplicate.kind).toBe('already-exists');
			expect(duplicate.message).toContain('Choose another name or remove the existing sandbox first');
			expect(duplicate.sandbox).toBe('box-1');

			const missing = path.join(workspace, 'does-not-exist');
			const failed = await rejection(runtime.create(createRequest(workspace, missing, { name: 'box-3' })));
			expect(failed.kind).toBe('command-failed');
			expect(failed.exitCode).toBe(1);
			expect(failed.message).toContain('does not exist');
		}
	);

	describe('a stale sbx daemon refusing the mounts (FLOW-87)', () => {
		it.concurrent('restarts the daemon once and retries the create, and says so', async ({ onTestFinished }) => {
			const log = new RecordingSandboxLog();
			const { harness, runtime, workspace, meta } = world(onTestFinished, 'stale-daemon', { log });

			await runtime.create(createRequest(workspace, meta));

			expect(harness.callsWithVerb('create')).toHaveLength(2);
			expect(harness.callsWithVerb('daemon', 'restart')).toHaveLength(1);
			expect(harness.state().sandboxes['box-1']).toBeDefined();
			expect(log.text()).toContain('restarting the sbx daemon once');
			expect(log.text()).toContain('succeeded after the sbx daemon restart');
		});

		it.concurrent('restarts once only: a second refusal is reported with what was seen and done', async ({ onTestFinished }) => {
			const { harness, runtime, workspace, meta } = world(onTestFinished, 'stale-daemon-forever');

			const error = await rejection(runtime.create(createRequest(workspace, meta)));

			expect(error.kind).toBe('command-failed');
			expect(error.message).toContain('mount policy denied');
			expect(error.message).toContain('"sbx daemon restart"');
			expect(error.message).toContain('sbx policy ls');
			expect(error.message).not.toContain('sbx login');
			expect(harness.callsWithVerb('create')).toHaveLength(2);
			expect(harness.callsWithVerb('daemon', 'restart')).toHaveLength(1);
		});

		it.concurrent('does not restart while another sandbox runs (a restart would stop it)', async ({ onTestFinished }) => {
			const { harness, runtime, workspace, meta } = world(onTestFinished, 'stale-daemon');
			fs.writeFileSync(
				path.join(harness.stateDir, 'state.json'),
				JSON.stringify({
					sandboxes: { other: { name: 'other', id: 'mock-other', agent: 'shell', status: 'running', mounts: [], workspaces: [], created_at: '2026-10-26T00:00:00Z' } },
					rules: [],
					secrets: [],
				})
			);

			const error = await rejection(runtime.create(createRequest(workspace, meta)));

			expect(error.message).toContain('other');
			expect(error.message).toContain('nothing was restarted');
			expect(harness.callsWithVerb('daemon', 'restart')).toHaveLength(0);
		});
	});

	it.concurrent(
		'converts a Git Bash style mount path to the Windows form sbx.exe needs',
		async ({ onTestFinished }) => {
			const { harness } = world(onTestFinished);
			const windowsRuntime = harness.runtime({ platform: 'win32' });
			// The directory does not exist on any machine: the mock refuses it, after recording what it received.
			const error = await rejection(
				windowsRuntime.create({
					name: 'box-1',
					agent: 'shell',
					mounts: [{ hostPath: '/c/Users/me/ws dir' }, { hostPath: 'd:/meta/' }],
					cpus: 2,
					memory: '2g',
				})
			);

			expect(error.kind).toBe('command-failed');
			expect(harness.callsWithVerb('create')[0]?.argv.slice(-2)).toEqual(['C:\\Users\\me\\ws dir', 'D:\\meta\\']);
		}
	);

	it.concurrent('refuses an invalid request before running any command', async ({ onTestFinished }) => {
		const { harness, runtime, workspace, meta } = world(onTestFinished);
		const cases: [string, Partial<CreateSandboxRequest>, string][] = [
			['a one-character name', { name: 'a' }, 'Sandbox name "a" is not valid'],
			['a name starting with a hyphen', { name: '-box' }, 'is not valid'],
			['the reserved name', { name: 'default' }, 'reserved'],
			['an uppercase agent', { agent: 'Shell' }, 'Agent "Shell" is not valid'],
			['zero cpus', { cpus: 0 }, 'cpus must be a whole number of at least 1'],
			['fractional cpus', { cpus: 1.5 }, 'cpus must be a whole number of at least 1'],
			['a memory without unit', { memory: '2048' }, 'must look like "512m" or "2g"'],
			['a memory below the minimum', { memory: '256m' }, 'below the sbx minimum of 512m'],
			['no mount', { mounts: [] }, 'needs at least one mount'],
			[
				'a read-only primary mount',
				{ mounts: [{ hostPath: workspace, readOnly: true }, { hostPath: meta }] },
				'first mount (the primary one) must be read/write',
			],
			['an image with whitespace', { image: 'a b' }, 'without whitespace'],
			['a relative mount', { mounts: [{ hostPath: 'relative/dir' }] }, 'cannot be given to sbx'],
		];

		for (const [label, override, message] of cases) {
			const error = await rejection(runtime.create(createRequest(workspace, meta, override)), label);

			expect(error.kind, label).toBe('invalid-argument');
			expect(error.message, label).toContain(message);
		}
		expect(harness.calls()).toEqual([]);
	});
});

describe('SbxCliRuntime exec', () => {
	it.concurrent(
		'runs commands with the exact argument array, -i/-w only when needed, the environment through a private env file, and a failing program as a result',
		async ({ onTestFinished }) => {
			const { harness, runtime } = await boxed(onTestFinished);
			const lastExec = (): string[] | undefined => harness.callsWithVerb('exec').at(-1)?.argv;

			const echoed = await runtime.exec({ sandbox: 'box-1', command: ['echo', 'hi there'] });
			expect(echoed).toEqual({ exitCode: 0, stdout: 'hi there\n', stderr: '' });
			expect(lastExec()).toEqual(['exec', 'box-1', '--', 'echo', 'hi there']);

			const piped = await runtime.exec({
				sandbox: 'box-1',
				command: ['cat'],
				stdin: 'echo "multi\nline"\n',
				cwd: '/c/Users/me/ws',
			});
			expect(piped.stdout).toBe('echo "multi\nline"\n');
			expect(lastExec()).toEqual(['exec', '-i', '-w', '/c/Users/me/ws', 'box-1', '--', 'cat']);
			const pwd = await runtime.exec({ sandbox: 'box-1', command: ['pwd'], cwd: '/c/Users/me/ws' });
			expect(pwd.stdout).toBe('/c/Users/me/ws\n');

			// The environment never reaches the command line, and the file that carried it is removed.
			const withEnv = await runtime.exec({
				sandbox: 'box-1',
				command: ['printenv', 'SECRET_TOKEN'],
				env: { SECRET_TOKEN: 'abc 123=x', OTHER: 'v' },
			});
			expect(withEnv).toMatchObject({ exitCode: 0, stdout: 'abc 123=x\n' });
			const envCall = harness.callsWithVerb('exec').at(-1);
			expect(envCall?.envFileContent).toBe('SECRET_TOKEN=abc 123=x\nOTHER=v\n');
			const envFileIndex = envCall?.argv.indexOf('--env-file') ?? -1;
			expect(envFileIndex).toBeGreaterThan(0);
			expect(envCall?.argv.join(' ')).not.toContain('abc 123');
			expect(fs.existsSync(envCall?.argv[envFileIndex + 1] ?? '')).toBe(false);

			// A non-zero exit and the separate stderr are a result, not an error; stderr chunks reach onStderr.
			const seen: string[] = [];
			const failed = await runtime.exec({
				sandbox: 'box-1',
				command: ['fail', '7', 'boom'],
				onStderr: text => seen.push(text),
			});
			expect(failed).toEqual({ exitCode: 7, stdout: '', stderr: 'boom\n' });
			expect(seen.join('')).toBe('boom\n');

			// A program that prints the not-found text of sbx is not a missing sandbox.
			const printed = await runtime.exec({
				sandbox: 'box-1',
				command: ['fail', '1', "error: sandbox 'box-1' not found"],
			});
			expect(printed.exitCode).toBe(1);

			// Same with the exit code sbx uses for a missing sandbox (125): the sandbox exists, so it is the program's own output.
			const printed125 = await runtime.exec({
				sandbox: 'box-1',
				command: ['fail', '125', "error: sandbox 'box-1' not found"],
			});
			expect(printed125.exitCode).toBe(125);
		}
	);

	// Deterministic: the mock prints line 1 and then WAITS for a gate file that this test creates when it receives line 1. A runtime
	// that buffered until the end would never open the gate (the mock then prints a timeout marker instead of line 2).
	it.concurrent('streams output while the command is still running', async ({ onTestFinished }) => {
		const { runtime, harness } = await boxed(onTestFinished);
		const gate = path.join(harness.stateDir, 'stream-gate');
		const chunks: string[] = [];

		const result = await runtime.exec({
			sandbox: 'box-1',
			command: ['stream-gated', gate],
			onStdout: text => {
				chunks.push(text);
				fs.writeFileSync(gate, 'open');
			},
		});

		expect(chunks.join('')).toBe('line 1\nline 2\n');
		expect(result.stdout).toBe('line 1\nline 2\n');
		// line 1 reached the callback before the command ended (it opened the gate that let line 2 be written).
		expect(chunks[0]).toBe('line 1\n');
	});

	it.concurrent(
		'kills the host process on abort and says that the sandbox process may keep running; an already aborted signal spawns nothing',
		async ({ onTestFinished }) => {
			const { harness, runtime } = await boxed(onTestFinished);
			const controller = new AbortController();

			const pending = runtime.exec({
				sandbox: 'box-1',
				command: ['hang'],
				signal: controller.signal,
				onStdout: () => controller.abort(),
			});
			const error = await rejection(pending);

			expect(error.kind).toBe('aborted');
			expect(error.message).toContain('does NOT stop a process already running inside the sandbox');

			const before = harness.callsWithVerb('exec').length;
			const aborted = new AbortController();
			aborted.abort();

			const again = await rejection(
				runtime.exec({ sandbox: 'box-1', command: ['true'], signal: aborted.signal })
			);

			expect(again.kind).toBe('aborted');
			expect(harness.callsWithVerb('exec')).toHaveLength(before);
		}
	);

	it.concurrent('kills the process and reports a timeout', async ({ onTestFinished }) => {
		const { runtime } = await boxed(onTestFinished, undefined, { execTimeoutMs: 300 });

		const error = await rejection(runtime.exec({ sandbox: 'box-1', command: ['hang'] }));

		expect(error.kind).toBe('timeout');
		expect(error.message).toContain('did not finish within 300 ms');
	});

	it.concurrent(
		'reports a missing sandbox as not-found with the real sbx wording for every operation, and refuses a service secret for it without calling "secret set"',
		async ({ onTestFinished }) => {
			const { harness, runtime } = world(onTestFinished);

			const exec = await rejection(runtime.exec({ sandbox: 'ghost-1', command: ['true'] }));
			expect(exec.kind).toBe('not-found');
			expect(exec.message).toContain("error: sandbox 'ghost-1' not found");
			expect(exec.message).toContain('sbx ls');

			const operations: [string, () => Promise<unknown>][] = [
				['stop', () => runtime.stop('ghost-1')],
				['start', () => runtime.start('ghost-1')],
				['rm', () => runtime.remove('ghost-1')],
				[
					'cp',
					() =>
						runtime.copyOut({
							sandbox: 'ghost-1',
							sandboxPath: '/x',
							hostPath: path.join(harness.makeDirectory(), 'x'),
						}),
				],
				['allow', () => runtime.allowNetwork({ sandbox: 'ghost-1', resources: ['localhost:1'] })],
			];
			for (const [label, act] of operations) {
				const error = await rejection(act(), label);

				expect(error.kind, label).toBe('not-found');
				expect(error.sandbox, label).toBe('ghost-1');
			}

			const secret = await rejection(
				runtime.setServiceSecret({ sandbox: 'ghost-1', service: 'openai', value: 'k' })
			);
			expect(secret.kind).toBe('not-found');
			expect(secret.message).toContain('Create the sandbox first');
			expect(harness.callsWithVerb('secret')).toEqual([]);
		}
	);

	it.concurrent(
		'refuses an invalid exec before running exec and leaves no env file behind',
		async ({ onTestFinished }) => {
			const { harness } = world(onTestFinished);
			const tempDirectory = harness.makeDirectory('exec-temp-');
			const guarded = harness.runtime({ tempDirectory });
			const cases: [string, Parameters<SbxCliRuntime['exec']>[0], string][] = [
				['an empty command', { sandbox: 'box-1', command: [] }, 'non-empty command'],
				['an empty argument', { sandbox: 'box-1', command: ['echo', ''] }, 'non-empty command'],
				[
					'a relative cwd',
					{ sandbox: 'box-1', command: ['true'], cwd: 'rel/dir' },
					'must be an absolute path as seen inside the sandbox',
				],
				[
					'a Windows cwd',
					{ sandbox: 'box-1', command: ['true'], cwd: 'C:\\x' },
					'Translate host paths with PathTranslator first',
				],
				[
					'a bad env name',
					{ sandbox: 'box-1', command: ['true'], env: { 'A B': '1' } },
					'Environment variable name "A B" is not valid',
				],
				[
					'a multi-line env value',
					{ sandbox: 'box-1', command: ['true'], env: { A: 'x\ny' } },
					'contains a newline',
				],
				['a bad sandbox name', { sandbox: 'x', command: ['true'] }, 'Sandbox name "x" is not valid'],
			];

			for (const [label, request, message] of cases) {
				const error = await rejection(guarded.exec(request), label);

				expect(error.kind, label).toBe('invalid-argument');
				expect(error.message, label).toContain(message);
			}
			expect(harness.callsWithVerb('exec')).toEqual([]);
			expect(fs.readdirSync(tempDirectory)).toEqual([]);
		}
	);
});

describe('SbxCliRuntime lifecycle, listing and copy', () => {
	it.concurrent(
		'lists, stops, restarts through exec, starts and removes with the exact arguments',
		async ({ onTestFinished }) => {
			const { harness, runtime, workspace, meta } = world(onTestFinished);
			expect(await runtime.list()).toEqual([]);
			expect(harness.callsWithVerb('ls')[0]?.argv).toEqual(['ls', '--json']);

			await runtime.create(createRequest(workspace, meta));
			expect(await runtime.list()).toEqual([
				{
					name: 'box-1',
					agent: 'shell',
					status: 'running',
					workspaces: [workspace, meta],
					cpus: 2,
					memoryMib: 2048,
					createdAt: '2026-10-26T00:00:00Z',
				},
			]);

			await runtime.stop('box-1');
			expect(harness.callsWithVerb('stop')[0]?.argv).toEqual(['stop', 'box-1']);
			expect((await runtime.list())[0]?.status).toBe('stopped');

			// An exec starts a stopped sandbox implicitly.
			await runtime.exec({ sandbox: 'box-1', command: ['true'] });
			expect((await runtime.list())[0]?.status).toBe('running');

			// start() is a trivial exec.
			await runtime.stop('box-1');
			await runtime.start('box-1');
			expect(harness.callsWithVerb('exec').at(-1)?.argv).toEqual(['exec', 'box-1', '--', 'true']);
			expect((await runtime.list())[0]?.status).toBe('running');

			await runtime.remove('box-1');
			expect(harness.callsWithVerb('rm')[0]?.argv).toEqual(['rm', '--force', 'box-1']);
			expect(await runtime.list()).toEqual([]);
		}
	);

	it.concurrent(
		'copies a directory in and a file out with the exact arguments, and refuses relative paths before running anything',
		async ({ onTestFinished }) => {
			const { harness, runtime, workspace, meta } = world(onTestFinished);
			const relativeSandbox = await rejection(
				runtime.copyIn({ sandbox: 'box-1', hostPath: harness.makeDirectory(), sandboxPath: 'rel' })
			);
			const relativeHost = await rejection(
				runtime.copyOut({ sandbox: 'box-1', sandboxPath: '/x', hostPath: 'rel' })
			);
			expect(relativeSandbox.message).toContain('must be absolute');
			expect(relativeHost.message).toContain('Copy destination path');
			expect(harness.calls()).toEqual([]);

			await runtime.create(createRequest(workspace, meta));
			const source = harness.makeDirectory('cp-src-');
			fs.writeFileSync(path.join(source, 'session.jsonl'), 'hello');
			const back = path.join(harness.makeDirectory('cp-back-'), 'copy');

			await runtime.copyIn({ sandbox: 'box-1', hostPath: source, sandboxPath: '/home/agent/store' });
			await runtime.copyOut({ sandbox: 'box-1', sandboxPath: '/home/agent/store', hostPath: back });

			expect(harness.callsWithVerb('cp').map(call => call.argv)).toEqual([
				['cp', source, 'box-1:/home/agent/store'],
				['cp', 'box-1:/home/agent/store', back],
			]);
			expect(fs.readFileSync(path.join(back, 'session.jsonl'), 'utf8')).toBe('hello');
			expect(fs.existsSync(harness.vmPath('box-1', '/home/agent/store/session.jsonl'))).toBe(true);
		}
	);
});

const HEADER_REQUEST = {
	sandbox: 'box-1',
	hosts: ['localhost', 'host.docker.internal'],
	envVar: 'HOST_TOKEN',
	placeholder: 'flow-ph-0123456789',
	valueCommand: 'echo s',
};

describe('SbxCliRuntime network rules and secrets', () => {
	it.concurrent(
		'adds and removes per-sandbox rules and secrets with the exact arguments, never machine-wide, keeps secret values off the command line, and drops them with the sandbox',
		async ({ onTestFinished }) => {
			const { harness, runtime } = await boxed(onTestFinished);
			const resources = ['localhost:19001', 'bedrock-runtime.us-east-1.amazonaws.com:443', '*.npmjs.org:443'];

			await runtime.allowNetwork({ sandbox: 'box-1', resources });
			await runtime.removeNetwork({ sandbox: 'box-1', resources });

			expect(harness.callsWithVerb('policy').map(call => call.argv)).toEqual([
				['policy', 'allow', 'network', '--sandbox', 'box-1', resources.join(',')],
				['policy', 'rm', 'network', '--sandbox', 'box-1', '--resource', resources.join(','), '--force'],
			]);
			expect(harness.state().rules).toEqual([]);

			await runtime.setSecret({
				sandbox: 'box-1',
				hosts: ['localhost', 'host.docker.internal', 'api.example.com'],
				envVar: 'HOST_TOKEN',
				placeholder: 'flow-ph-0123456789',
				valueCommand: 'type C:\\secrets\\token.txt',
			});
			await runtime.removeSecret({ sandbox: 'box-1', placeholder: 'flow-ph-0123456789' });

			expect(harness.callsWithVerb('secret').map(call => call.argv)).toEqual([
				[
					'secret',
					'set-custom',
					'--sandbox',
					'box-1',
					'--host',
					'localhost',
					'--host',
					'host.docker.internal',
					'--host',
					'api.example.com',
					'--env',
					'HOST_TOKEN',
					'--placeholder',
					'flow-ph-0123456789',
					'--command',
					'type C:\\secrets\\token.txt',
				],
				['secret', 'rm', '--sandbox', 'box-1', '--placeholder', 'flow-ph-0123456789', '--force'],
			]);
			expect(harness.state().secrets).toEqual([]);

			// The service key travels on standard input, never in the arguments.
			await runtime.setServiceSecret({ sandbox: 'box-1', service: 'openai', value: 'sk-test-key-123' });
			const serviceCall = harness.callsWithVerb('secret', 'set').at(-1);
			expect(serviceCall?.argv).toEqual(['secret', 'set', 'openai', '--sandbox', 'box-1']);
			expect(serviceCall?.stdin).toBe('sk-test-key-123\n');
			expect(JSON.stringify(serviceCall?.argv)).not.toContain('sk-test-key-123');
			expect(harness.state().secrets).toEqual([{ sandbox: 'box-1', service: 'openai', valueLength: 15 }]);

			// Whatever the sequence, every scoped call names the sandbox.
			await runtime.allowNetwork({ sandbox: 'box-1', resources: ['example.org:443'] });
			const scoped = harness
				.calls()
				.filter(call => ['policy', 'secret'].includes(call.argv[0] ?? '') && call.argv[1] !== 'ls');
			expect(scoped).toHaveLength(6);
			for (const call of scoped) {
				const index = call.argv.indexOf('--sandbox');
				expect(index, `no --sandbox in: ${call.argv.join(' ')}`).toBeGreaterThan(-1);
				expect(call.argv[index + 1]).toBe('box-1');
			}

			// The rules and secrets scoped to a sandbox go with it.
			await runtime.setSecret({
				sandbox: 'box-1',
				hosts: ['localhost'],
				envVar: 'TOKEN',
				placeholder: 'placeholder-1',
				valueCommand: 'echo s',
			});
			await runtime.setServiceSecret({ sandbox: 'box-1', service: 'anthropic', value: 'sk-ant-test' });
			await runtime.remove('box-1');

			expect(harness.state().rules).toEqual([]);
			expect(harness.state().secrets).toEqual([]);
		}
	);

	it.concurrent(
		'passes --header right after the --host arguments (before --env) only when the secret names a header, and the mock records it',
		async ({ onTestFinished }) => {
			const { harness, runtime } = await boxed(onTestFinished);
			const request = {
				sandbox: 'box-1',
				hosts: ['localhost', 'host.docker.internal'],
				envVar: 'HOST_TOKEN',
				placeholder: 'flow-ph-0123456789',
				valueCommand: 'echo s',
			};

			await runtime.setSecret({ ...request, header: 'Authorization' });
			await runtime.setSecret({ ...request, placeholder: 'flow-ph-9876543210' });

			const calls = harness.callsWithVerb('secret', 'set-custom');
			expect(calls.map(call => call.argv)).toEqual([
				[
					'secret',
					'set-custom',
					'--sandbox',
					'box-1',
					'--host',
					'localhost',
					'--host',
					'host.docker.internal',
					'--header',
					'Authorization',
					'--env',
					'HOST_TOKEN',
					'--placeholder',
					'flow-ph-0123456789',
					'--command',
					'echo s',
				],
				[
					'secret',
					'set-custom',
					'--sandbox',
					'box-1',
					'--host',
					'localhost',
					'--host',
					'host.docker.internal',
					'--env',
					'HOST_TOKEN',
					'--placeholder',
					'flow-ph-9876543210',
					'--command',
					'echo s',
				],
			]);
			expect(harness.state().secrets.map(secret => secret.headers)).toEqual([['Authorization'], []]);
		}
	);

	it.concurrent(
		'retries once without --header and logs one line when an older sbx refuses it for a local secret',
		async ({ onTestFinished }) => {
			const log = new RecordingSandboxLog();
			const { harness, runtime } = await boxed(onTestFinished, 'local-header-refused', { log });

			await runtime.setSecret({ ...HEADER_REQUEST, header: 'Authorization' });

			const calls = harness.callsWithVerb('secret', 'set-custom');
			expect(calls).toHaveLength(2);
			expect(calls[0]?.argv).toContain('--header');
			expect(calls[1]?.argv).not.toContain('--header');
			expect(harness.state().secrets).toHaveLength(1);
			expect(log.lines.filter(line => !line.includes('set-custom spawn:'))).toEqual([
				'info: sbx does not accept --header for a local secret (older sbx): registered without it; the placeholder is replaced wherever the sandbox sends it',
			]);
		}
	);

	it.concurrent(
		'accepts --header in one call without a notice line, and propagates any other failure after one call',
		async ({ onTestFinished }) => {
			const log = new RecordingSandboxLog();
			const accepted = await boxed(onTestFinished, undefined, { log });
			await accepted.runtime.setSecret({ ...HEADER_REQUEST, header: 'Authorization' });
			expect(accepted.harness.callsWithVerb('secret', 'set-custom')).toHaveLength(1);
			expect(log.lines.filter(line => !line.includes('set-custom spawn:'))).toEqual([]);

			// No sandbox "box-1": sbx fails with its own error, which is not the --header refusal.
			const other = world(onTestFinished, undefined, { log });
			const error = await rejection(other.runtime.setSecret({ ...HEADER_REQUEST, header: 'Authorization' }));
			expect(error.kind).toBe('not-found');
			expect(other.harness.callsWithVerb('secret', 'set-custom')).toHaveLength(1);
			expect(log.lines.filter(line => !line.includes('set-custom spawn:'))).toEqual([]);
		}
	);

	it.concurrent(
		'refuses invalid resources, secrets and service secrets before running any policy or secret command',
		async ({ onTestFinished }) => {
			const { harness, runtime } = world(onTestFinished);
			const resourceCases: [string, string[], string][] = [
				['no resource', [], 'at least one'],
				['a host without port', ['localhost'], 'Network resource "localhost" is not valid'],
				['a catch-all', ['**'], 'never opens a catch-all pattern'],
				['a catch-all with a port', ['**:443'], 'never opens a catch-all pattern'],
				['a single star host', ['*:443'], 'never opens a catch-all pattern'],
				['a scheme', ['https://example.org:443'], 'is not valid'],
				['whitespace', ['a b:1'], 'is not valid'],
			];
			for (const [label, resources, message] of resourceCases) {
				const allow = await rejection(runtime.allowNetwork({ sandbox: 'box-1', resources }), label);
				const remove = await rejection(runtime.removeNetwork({ sandbox: 'box-1', resources }), label);

				expect(allow.kind, label).toBe('invalid-argument');
				expect(allow.message, label).toContain(message);
				expect(remove.kind, label).toBe('invalid-argument');
			}

			const base = {
				sandbox: 'box-1',
				hosts: ['localhost'],
				envVar: 'TOKEN',
				placeholder: 'placeholder-1',
				valueCommand: 'echo s',
			};
			const secretCases: [string, Partial<typeof base & { header: string }>, string][] = [
				['a host with a port', { hosts: ['localhost:19001'] }, 'WITHOUT a port'],
				['a catch-all host', { hosts: ['*'] }, 'every site'],
				['no host', { hosts: [] }, 'at least one host'],
				['a bad env var', { envVar: '1BAD' }, 'not a valid variable name'],
				['a short placeholder', { placeholder: 'abc' }, 'at least 8 characters'],
				['an empty value command', { valueCommand: '  ' }, 'valueCommand'],
				['a header with a colon', { header: 'Authorization:' }, 'Secret header "Authorization:"'],
				['a header with a space', { header: 'X Token' }, 'for example "Authorization"'],
				['an empty header', { header: '' }, 'for example "Authorization"'],
				['a too long header', { header: 'a'.repeat(65) }, 'for example "Authorization"'],
			];
			for (const [label, override, message] of secretCases) {
				const error = await rejection(runtime.setSecret({ ...base, ...override }), label);

				expect(error.kind, label).toBe('invalid-argument');
				expect(error.message, label).toContain(message);
			}

			const serviceCases: [string, { service: string; value: string }, string][] = [
				['an unknown service', { service: 'bedrock', value: 'k' }, 'is not an sbx built-in service'],
				['an empty key', { service: 'openai', value: '  ' }, 'is empty'],
				['a key with a newline', { service: 'openai', value: 'a\nb' }, 'newline or NUL'],
			];
			for (const [label, override, message] of serviceCases) {
				const error = await rejection(
					// violations-suppress: ts/no-unsafe-type-cast the test passes an invalid service on purpose
					runtime.setServiceSecret({ sandbox: 'box-1', ...override } as Parameters<
						SbxCliRuntime['setServiceSecret']
					>[0]),
					label
				);

				expect(error.kind, label).toBe('invalid-argument');
				expect(error.message, label).toContain(message);
			}

			const placeholder = await rejection(runtime.removeSecret({ sandbox: 'box-1', placeholder: 'x' }));
			expect(placeholder.kind).toBe('invalid-argument');

			expect(harness.callsWithVerb('policy')).toEqual([]);
			expect(harness.callsWithVerb('secret')).toEqual([]);
		}
	);

	it.concurrent(
		'reports removing a rule as not-found when the sandbox is gone (keeping the sbx text as the cause), also when another sandbox covers it, and as command-failed when the sandbox exists but has no such rule',
		async ({ onTestFinished }) => {
			const { harness, runtime, workspace, meta } = world(onTestFinished);
			await runtime.create(createRequest(workspace, meta));
			await runtime.create(createRequest(workspace, meta, { name: 'box-2' }));
			await runtime.allowNetwork({ sandbox: 'box-1', resources: ['localhost:7'] });
			await runtime.allowNetwork({ sandbox: 'box-2', resources: ['localhost:7'] });
			await runtime.allowNetwork({ sandbox: 'box-1', resources: ['localhost:1'] });
			await runtime.remove('box-1');

			const gone = await rejection(runtime.removeNetwork({ sandbox: 'box-1', resources: ['localhost:1'] }));
			expect(gone.kind).toBe('not-found');
			expect(gone.message).toContain('Sandbox "box-1" does not exist');
			expect(gone.message).toContain('no scoped policy found for sandbox "box-1"');
			expect(gone.cause).toBeInstanceOf(SandboxError);

			const covered = await rejection(runtime.removeNetwork({ sandbox: 'box-1', resources: ['localhost:7'] }));
			expect(covered.kind).toBe('not-found');
			expect(covered.message).toContain(
				'is covered by rule mock-rule-2 in sandbox "box-2", not in sandbox "box-1"'
			);
			expect(harness.state().rules.map(rule => rule['sandbox_id'])).toEqual(['box-2']);

			const noRule = await rejection(runtime.removeNetwork({ sandbox: 'box-2', resources: ['localhost:1'] }));
			expect(noRule.kind).toBe('command-failed');
		}
	);
});

describe('SbxCliRuntime environment, version and binary', () => {
	it.concurrent(
		'sets MSYS_NO_PATHCONV=1 for every sbx child even when the caller sets another value, and checks the pinned version once per instance, before the first command',
		async ({ onTestFinished }) => {
			const { harness, workspace, meta } = world(onTestFinished);
			const runtime = harness.runtime({ env: { ...harness.env(), MSYS_NO_PATHCONV: '0' } });

			await runtime.create(createRequest(workspace, meta));
			await runtime.list();
			await runtime.stop('box-1');

			const calls = harness.calls();
			expect(calls.map(call => call.argv[0])).toEqual(['version', 'create', 'exec', 'ls', 'stop']);
			expect(calls.every(call => call.msysNoPathconv === '1')).toBe(true);
		}
	);

	it.concurrent(
		'refuses any other sbx version naming expected, found and the fix, does not cache the failure, and readVersion reports it without enforcing the pin',
		async ({ onTestFinished }) => {
			const { harness, runtime, workspace, meta } = world(onTestFinished, 'version:0.50.0');

			const error = await rejection(runtime.create(createRequest(workspace, meta)));

			expect(error.kind).toBe('version-mismatch');
			expect(error.message).toContain('sbx 0.50.0 found at');
			expect(error.message).toContain(MOCK_SBX_PATH);
			expect(error.message).toContain('validated against sbx 0.51.0, 0.55.0 and 0.57.0 only');
			expect(error.message).toContain('https://github.com/docker/sbx-releases/releases/tag/v0.51.0');
			expect(error.message).toContain('https://github.com/docker/sbx-releases/releases/tag/v0.55.0');
			expect(error.message).toContain('https://github.com/docker/sbx-releases/releases/tag/v0.57.0');
			expect(error.message).toContain('SUPPORTED_SBX_VERSIONS');
			expect(harness.callsWithVerb('create')).toEqual([]);

			await rejection(runtime.list());
			expect(harness.callsWithVerb('version')).toHaveLength(2);

			expect(await runtime.readVersion()).toEqual({
				version: '0.50.0',
				commit: '7d55286de0c775148b985ed349f760f1eba06203',
				binaryPath: MOCK_SBX_PATH,
			});
		}
	);

	it.concurrent(
		'fails with an actionable message when the executable does not exist or is not sbx, and surfaces a daemon failure with its stderr',
		async ({ onTestFinished }) => {
			const { harness } = world(onTestFinished);
			const missing = path.join(harness.makeDirectory(), 'sbx.exe');
			const absent = await rejection(harness.runtime({ binaryPath: missing }).list());
			expect(absent.kind).toBe('binary-missing');
			expect(absent.message).toContain(missing);
			expect(absent.message).toContain('"binaryPath" option');

			const notSbx = path.join(harness.makeDirectory(), 'fake-sbx.mjs');
			fs.writeFileSync(notSbx, 'console.log("hello");\n');
			const unreadable = await rejection(harness.runtime({ binaryPath: notSbx }).list());
			expect(unreadable.kind).toBe('output-unparsable');
			expect(unreadable.message).toContain('Cannot read the sbx version');

			const down = world(onTestFinished, 'daemon-down');
			const daemon = await rejection(down.runtime.list());
			expect(daemon.kind).toBe('command-failed');
			expect(daemon.message).toContain('cannot connect to the sandbox daemon');
		}
	);

	it.concurrent(
		'reads settings, diagnose and the network policy through the same pinned runtime',
		async ({ onTestFinished }) => {
			const { harness, runtime } = world(onTestFinished);

			expect(await runtime.readSetting('ssh.agentForwardingEnabled')).toBe(true);
			expect(await runtime.readSetting('no.such.key')).toBeUndefined();
			expect((await runtime.readDiagnose()).checks.some(check => check.name === 'Authentication')).toBe(true);
			expect(await runtime.readNetworkPolicy()).toMatchObject({ mode: 'restricted' });
			expect(harness.calls().map(call => call.argv.join(' '))).toEqual([
				'version',
				'settings ls --json',
				'settings ls --json',
				'diagnose --json',
				'policy ls --json',
			]);
		}
	);
});

describe('SbxCliRuntime notices printed by sbx itself', () => {
	// Fixtures exec-first-after-create and exec-after-stop: the default templates print a banner on the stdout of the first
	// bash of a sandbox, and `sbx exec` announces on stderr that it started a stopped sandbox.
	it.concurrent(
		'create absorbs the first-bash banner, with or without an image, so the first command sees only its own output',
		async ({ onTestFinished }) => {
			for (const image of [undefined, 'flow-sandbox:test']) {
				const { harness, runtime, workspace, meta } = world(onTestFinished, 'bash-canned');
				await runtime.create(createRequest(workspace, meta, image === undefined ? {} : { image }));

				const first = await runtime.exec({ sandbox: 'box-1', command: ['bash', '-c', 'echo step'] });

				expect(first, String(image)).toEqual({ exitCode: 0, stdout: 'mock-sandbox-output\n', stderr: '' });
				expect(harness.callsWithVerb('exec')[0]?.argv, String(image)).toEqual([
					'exec',
					'box-1',
					'--',
					'bash',
					'-c',
					'true',
				]);
			}
		}
	);

	// The executable lookup answers `/usr/local/bin/bash` and the engine runs exactly that path. The mock must treat the path and the name as the
	// same program (a script staged into the VM runs through `bash -c <cleanup> ... /usr/local/bin/bash`; one that is not staged runs the path directly).
	it.concurrent(
		'the mock runs a program given by its absolute VM path like the program of the same name',
		async ({ onTestFinished }) => {
			const { runtime, workspace, meta } = world(onTestFinished, 'bash-canned');
			await runtime.create(createRequest(workspace, meta));

			const byName = await runtime.exec({ sandbox: 'box-1', command: ['bash', '-e', '-u', '/tmp/x.sh'] });
			const byPath = await runtime.exec({
				sandbox: 'box-1',
				command: ['/usr/local/bin/bash', '-e', '-u', '/tmp/x.sh'],
			});

			expect(byPath).toEqual(byName);
			expect(byPath.exitCode).toBe(0);
		}
	);

	it.concurrent(
		'the mock answers the credential substitution check with 204, or 403 under ping-unsubstituted (SYNTHETIC)',
		async ({ onTestFinished }) => {
			const ok = world(onTestFinished, 'bash-canned');
			await ok.runtime.create(createRequest(ok.workspace, ok.meta));
			const bad = world(onTestFinished, 'bash-canned,ping-unsubstituted');
			await bad.runtime.create(createRequest(bad.workspace, bad.meta));
			const check = ['bash', '-c', 'curl ... /ping', 'flow-credential-check', '41234'];

			const accepted = await ok.runtime.exec({ sandbox: 'box-1', command: check });
			const refused = await bad.runtime.exec({ sandbox: 'box-1', command: check });

			expect(accepted.stdout.trim().endsWith('204')).toBe(true);
			expect(refused.stdout.trim().endsWith('403')).toBe(true);
		}
	);

	it.concurrent(
		'create fails with the fix when the new sandbox has no bash, naming the sandbox that now exists',
		async ({ onTestFinished }) => {
			const { runtime, workspace, meta } = world(onTestFinished, 'no-bash');

			const error = await rejection(runtime.create(createRequest(workspace, meta)));

			expect(error.kind).toBe('command-failed');
			expect(error.message).toContain('Sandbox "box-1" was created');
			expect(error.message).toContain('sbx rm');
			expect(error.message).toContain('bash');
		}
	);

	it.concurrent(
		'removes the start notice of an exec on a stopped sandbox from the result and the stream, and keeps the command stderr',
		async ({ onTestFinished }) => {
			const { runtime } = await boxed(onTestFinished);
			await runtime.stop('box-1');
			const streamed: string[] = [];

			const restarted = await runtime.exec({
				sandbox: 'box-1',
				command: ['stderr', 'program says hi'],
				onStderr: text => streamed.push(text),
			});

			expect(restarted).toEqual({ exitCode: 0, stdout: '', stderr: 'program says hi\n' });
			expect(streamed.join('')).toBe('program says hi\n');

			// Running sandbox: nothing to remove, and a program printing the notice of ANOTHER sandbox keeps it.
			const other = '  ✓ sandbox other-1 — started';
			const printed = await runtime.exec({ sandbox: 'box-1', command: ['stderr', other] });
			expect(printed.stderr).toBe(`${other}\n`);
		}
	);
});

describe('SbxCliRuntime set-custom spawn diagnostics (FLOW-62)', () => {
	const REQUEST = { ...HEADER_REQUEST, header: 'Authorization', valueCommand: 'cat /tmp/some dir/secret file' };
	const PREFIX = 'info: sbx secret set-custom spawn: ';

	function spawnLines(log: RecordingSandboxLog): string[] {
		return log.lines.filter(line => line.startsWith(PREFIX));
	}

	it.concurrent(
		'logs one spawn line per set-custom attempt before it runs, with argv as a JSON array where --command is followed by exactly one entry',
		async ({ onTestFinished }) => {
			const log = new RecordingSandboxLog();
			const { harness, runtime } = await boxed(onTestFinished, undefined, { log });

			await runtime.setSecret(REQUEST);

			const lines = spawnLines(log);
			expect(lines).toHaveLength(1);
			const line = lines[0] ?? '';
			expect(line).toMatch(/^info: sbx secret set-custom spawn: sandbox=box-1 binary=\S.* argv=\[/);
			const argv = JSON.parse(/ argv=(\[.*?\]) cwd=/.exec(line)?.[1] ?? 'null') as string[];
			const commandIndex = argv.indexOf('--command');
			expect(argv.slice(commandIndex)).toEqual(['--command', 'cat /tmp/some dir/secret file']);
			expect(argv).toContain('flow-ph-0123456789');
			expect(line).toContain(` cwd=${process.cwd()} stdin=none env=`);
			expect(harness.callsWithVerb('secret', 'set-custom')).toHaveLength(1);
		}
	);

	it.concurrent(
		'logs one line per attempt on the --header retry, and the line comes before the run',
		async ({ onTestFinished }) => {
			const log = new RecordingSandboxLog();
			const { runtime } = await boxed(onTestFinished, 'local-header-refused', { log });

			await runtime.setSecret(REQUEST);

			expect(log.lines.map(line => (line.startsWith(PREFIX) ? 'spawn' : 'other'))).toEqual([
				'spawn',
				'other',
				'spawn',
			]);
			expect(spawnLines(log)[0]).toContain('"--header"');
			expect(spawnLines(log)[1]).not.toContain('"--header"');
		}
	);

	it.concurrent(
		'prints the whitelisted variables, the PATH length, SBX_* names as <set> and no other environment value',
		async ({ onTestFinished }) => {
			const log = new RecordingSandboxLog();
			const harness = new MockSbxHarness();
			onTestFinished(() => harness.dispose());
			const env: NodeJS.ProcessEnv = {
				...harness.env(),
				HOME: '/home/someone',
				DOCKER_HOST: 'npipe:////./pipe/docker',
				PATH: '/aaa:/bbb',
				SBX_TOKEN_VALUE: 'sbx-value-must-not-appear',
				UNRELATED_API_KEY: 'unrelated-value-must-not-appear',
			};
			delete env['XDG_RUNTIME_DIR'];
			const runtime = harness.runtime({ log, env });
			await runtime.create(createRequest(harness.makeDirectory('ws-'), harness.makeDirectory('meta-')));

			await runtime.setSecret(REQUEST);

			const line = spawnLines(log)[0] ?? '';
			expect(line).toContain('HOME="/home/someone"');
			expect(line).toContain('DOCKER_HOST="npipe:////./pipe/docker"');
			expect(line).toContain('XDG_RUNTIME_DIR=<unset>');
			expect(line).toContain('PATH_length=9');
			expect(line).toContain('SBX_TOKEN_VALUE=<set>');
			expect(line).toContain('UNRELATED_API_KEY');
			expect(line).not.toContain('sbx-value-must-not-appear');
			expect(line).not.toContain('unrelated-value-must-not-appear');
			expect(line).not.toContain('/aaa:/bbb');
		}
	);

	it.concurrent('does not throw when no log is given', async ({ onTestFinished }) => {
		const { harness, runtime } = await boxed(onTestFinished);

		await runtime.setSecret(REQUEST);

		expect(harness.callsWithVerb('secret', 'set-custom')).toHaveLength(1);
	});
});

describe('SbxCliRuntime.readSettingText (sbx settings get KEY)', () => {
	// A script standing in for sbx 0.57.0: answers `version` and `settings get` with the texts captured on the box.
	function sbx057(
		onTestFinished: (cleanup: () => void) => void,
		settingsGet: { stdout: string; stderr: string; exit: number }
	) {
		const harness = new MockSbxHarness();
		onTestFinished(() => harness.dispose());
		const file = path.join(harness.makeDirectory(), 'sbx057.mjs');
		fs.writeFileSync(
			file,
			[
				'const argv = process.argv.slice(2);',
				"if (argv[0] === 'version') { console.log('sbx version v0.57.0 9d19048e5ee8fb0caeefbb564ec858260a6ce6dc (build 49778848696.1)'); process.exit(0); }",
				`if (argv.join(' ') === 'settings get secret.allowPlaintextHTTP') { process.stdout.write(${JSON.stringify(settingsGet.stdout)}); process.stderr.write(${JSON.stringify(settingsGet.stderr)}); process.exit(${settingsGet.exit}); }`,
				"console.error('unexpected: ' + argv.join(' ')); process.exit(9);",
			].join('\n')
		);
		return harness.runtime({ binaryPath: file });
	}

	it.concurrent('returns the trimmed bare value printed by a successful settings get', async ({ onTestFinished }) => {
		const runtime = sbx057(onTestFinished, { stdout: 'localhost\n', stderr: '', exit: 0 });

		expect(await runtime.readSettingText('secret.allowPlaintextHTTP')).toBe('localhost');
	});

	it.concurrent('fails with the sbx error text when the key is unknown (exit 1)', async ({ onTestFinished }) => {
		const runtime = sbx057(onTestFinished, {
			stdout: '',
			stderr: 'error: setting "secret.allowPlaintextHTTP" is not defined\n  try: sbx settings ls\n',
			exit: 1,
		});

		const error = await rejection(runtime.readSettingText('secret.allowPlaintextHTTP'));

		expect(error.kind).toBe('command-failed');
		expect(error.message).toContain('is not defined');
	});

	it.concurrent('fails as unparsable when the command succeeds with an empty output', async ({ onTestFinished }) => {
		const runtime = sbx057(onTestFinished, { stdout: '', stderr: '', exit: 0 });

		expect((await rejection(runtime.readSettingText('secret.allowPlaintextHTTP'))).kind).toBe('output-unparsable');
	});
});
