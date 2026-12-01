import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import { createRequire } from 'node:module';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createIsolatedCliEnv } from '../test-utils/IsolatedCliEnv';

// The shim published as bin/flow.js is ci/templates/bin-shim.js.tmpl with three placeholders filled in by
// ci/scripts/generate-dist-package.sh. It is rendered here the same way and run, so a change of the template is tested.
const TEMPLATE = path.resolve(
	path.dirname(fileURLToPath(import.meta.url)),
	'..',
	'..',
	'..',
	'..',
	'ci',
	'templates',
	'bin-shim.js.tmpl'
);
const HOST_KEY = `${process.platform}-${os.arch()}`;

interface ShimDeps {
	platform: string;
	arch: string;
	args: string[];
	env: NodeJS.ProcessEnv;
	nodePath: string;
	bundlePath: string;
	exists: (p: string) => boolean;
	execFile: (bin: string, args: string[], opts: Record<string, unknown>) => void;
	stderr: { write: (text: string) => void };
}

function render(platforms: string): string {
	return fs
		.readFileSync(TEMPLATE, 'utf8')
		.replace(/\{\{CLI_NAME\}\}/g, 'flow')
		.replace(/\{\{PKG_NAME\}\}/g, '@wadeck-app/flow-cli')
		.replace(/\{\{PLATFORMS\}\}/g, platforms);
}

describe('bin shim template (bin/flow.js of @wadeck-app/flow-cli)', () => {
	let dir: string;
	let run: (deps: ShimDeps) => number;
	let stderrText: string;
	let calls: Array<{ bin: string; args: string[]; opts: Record<string, unknown> }>;

	function deps(overrides: Partial<ShimDeps> = {}): ShimDeps {
		return {
			platform: 'linux',
			arch: 'x64',
			args: [],
			env: { PATH: '/bin' },
			nodePath: '/usr/bin/node',
			bundlePath: '/pkg/flow.cjs',
			exists: () => true,
			execFile: (bin, args, opts) => {
				calls.push({ bin, args, opts });
			},
			stderr: {
				write: text => {
					stderrText += text;
				},
			},
			...overrides,
		};
	}

	beforeEach(() => {
		dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flow-shim-'));
		calls = [];
		stderrText = '';
		const shimPath = path.join(dir, 'shim.js');
		fs.writeFileSync(shimPath, render('win32-x64,darwin-arm64,linux-x64'));
		run = (createRequire(import.meta.url)(shimPath) as { run: (d: ShimDeps) => number }).run;
	});

	afterEach(() => {
		fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
	});

	it('has no placeholder left once rendered, and no native launcher or platform package', () => {
		const rendered = render('win32-x64,darwin-arm64,linux-x64');
		expect(rendered).not.toMatch(/\{\{[A-Z_]+\}\}/);
		expect(rendered).not.toContain('LAUNCHER_BUNDLE_OVERRIDE');
		expect(rendered).not.toMatch(/\.exe\b/);
		expect(rendered).not.toContain('flow-cli-win32-x64');
	});

	it('runs `start` like any other command: node on the bundle, nothing else', () => {
		const code = run(deps({ args: ['start'] }));

		expect(code).toBe(0);
		expect(calls).toHaveLength(1);
		expect(calls[0]!.bin).toBe('/usr/bin/node');
		expect(calls[0]!.args).toEqual(['/pkg/flow.cjs', 'start']);
		// No override variable is added: the bundle finds itself, as it does for `flow run`.
		expect(calls[0]!.opts['env']).toEqual({ PATH: '/bin' });
		expect(calls[0]!.opts['windowsHide']).toBe(true);
	});

	it('forwards every argument as an array item, in order', () => {
		run(deps({ args: ['run', 'my flow.yml', '--input', 'a b'] }));

		expect(calls[0]!.args).toEqual(['/pkg/flow.cjs', 'run', 'my flow.yml', '--input', 'a b']);
	});

	it('inherits stdio by default, so a pipe receives the output', () => {
		run(deps({ args: ['status'] }));

		expect(calls[0]!.opts['stdio']).toBe('inherit');
	});

	it('strips --cli-background / --cli-foreground and the last one wins', () => {
		run(deps({ args: ['start', '--cli-foreground', '--cli-background'] }));
		run(deps({ args: ['start', '--cli-background', '--cli-foreground'] }));

		expect(calls[0]!.args).toEqual(['/pkg/flow.cjs', 'start']);
		expect(calls[0]!.opts['stdio']).toBe('ignore');
		expect(calls[1]!.opts['stdio']).toBe('inherit');
	});

	it('refuses an unsupported host first thing, naming the supported ones, and runs nothing', () => {
		const code = run(deps({ platform: 'darwin', arch: 'x64', exists: () => false }));

		expect(code).toBe(1);
		expect(stderrText).toContain('unsupported platform darwin-x64');
		expect(stderrText).toContain('win32-x64, darwin-arm64, linux-x64');
		expect(calls).toHaveLength(0);
	});

	it('says the installation is incomplete, and how to fix it, when the bundle is missing', () => {
		const code = run(deps({ exists: () => false }));

		expect(code).toBe(1);
		expect(stderrText).toContain('the CLI bundle /pkg/flow.cjs is missing');
		expect(stderrText).toContain('npm install -g @wadeck-app/flow-cli');
		expect(calls).toHaveLength(0);
	});

	it('returns the exit status of the bundle', () => {
		const code = run(
			deps({
				execFile: () => {
					throw Object.assign(new Error('failed'), { status: 3 });
				},
			})
		);

		expect(code).toBe(3);
		expect(stderrText).toBe('');
	});

	it('explains why node could not be started', () => {
		const code = run(
			deps({
				execFile: () => {
					throw Object.assign(new Error('spawn /usr/bin/node ENOENT'), { code: 'ENOENT' });
				},
			})
		);

		expect(code).toBe(1);
		expect(stderrText).toContain(
			'cannot run node on the CLI bundle /pkg/flow.cjs (/usr/bin/node) on linux-x64: ENOENT'
		);
		expect(stderrText).toContain('npm install -g @wadeck-app/flow-cli');
	});

	it('explains a termination by signal', () => {
		const code = run(
			deps({
				execFile: () => {
					throw Object.assign(new Error('killed'), { signal: 'SIGKILL' });
				},
			})
		);

		expect(code).toBe(1);
		expect(stderrText).toContain('terminated by signal SIGKILL');
	});

	it('explains a failure that is not an Error object', () => {
		const code = run(
			deps({
				execFile: () => {
					// eslint-disable-next-line @typescript-eslint/only-throw-error -- the shim must survive anything thrown
					throw 'boom';
				},
			})
		);

		expect(code).toBe(1);
		expect(stderrText).toContain(': boom');
	});

	it('runs for real: `flow start` reaches the bundle through node, on this host', () => {
		const binDir = path.join(dir, 'bin');
		fs.mkdirSync(binDir);
		fs.writeFileSync(path.join(binDir, 'flow.js'), render(HOST_KEY));
		fs.writeFileSync(path.join(dir, 'flow.cjs'), 'process.stdout.write(JSON.stringify(process.argv.slice(2)));');

		const isolated = createIsolatedCliEnv();
		try {
			const result = spawnSync(
				process.execPath,
				[path.join(binDir, 'flow.js'), 'start', '--cli-foreground', 'x'],
				{
					encoding: 'utf8',
					windowsHide: true,
					env: isolated.env,
				}
			);

			expect(result.stderr).toBe('');
			expect(result.status).toBe(0);
			expect(JSON.parse(result.stdout)).toEqual(['start', 'x']);
		} finally {
			isolated.cleanup();
		}
	});
});
