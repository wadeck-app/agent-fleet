import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { CREDENTIAL_TOKEN_VARIABLE } from './CredentialProcessScript';
import { NodeCommandRunner } from './NodeCommandRunner';
import { RenewProcessScript } from './RenewProcessScript';
import { BashRequirement } from './testing/BashRequirement';
import { failure } from './testing/ExpectedFailures';

const roots: string[] = [];

// Several tests run a real bash: a machine without it must fail with the reason, not skip.
beforeAll(() => BashRequirement.assertAvailable());

afterEach(() => {
	for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
});

describe('RenewProcessScript.render', () => {
	it('POSTs /renew?profile=<alias> to host.docker.internal on the endpoint port with the placeholder bearer, an empty body, and holds no credential', () => {
		const script = RenewProcessScript.render(41234);

		expect(script.startsWith('#!/bin/bash\n')).toBe(true);
		expect(script).toContain('-X POST --data-binary \'\'');
		expect(script).toContain('"http://host.docker.internal:41234/renew?profile=${alias_name}"');
		expect(script).toContain('-H "Authorization: Bearer ${FLOW_CREDENTIAL_TOKEN}"');
		expect(script).toContain(`-m ${RenewProcessScript.CURL_TIMEOUT_SECONDS}`);
		expect(script).not.toMatch(/AKIA|ASIA|aws_secret|SecretAccessKey/);
	});

	it('refuses a port that is not a TCP port', () => {
		for (const port of [0, -1, 65536, 1.5, Number.NaN]) {
			expect(failure(() => RenewProcessScript.render(port), String(port)).message, String(port)).toContain(
				'needs the endpoint port (1 to 65535)'
			);
		}
	});
});

/** Runs the script with bash and a stand-in `curl` first on the PATH: the script's own logic, not the HTTP exchange (live check). */
describe('RenewProcessScript executed by bash', () => {
	const runner = new NodeCommandRunner();

	async function run(options: {
		args: string[];
		token?: string;
		curlStatus?: string;
		curlBody?: string;
		curlExit?: number;
	}): Promise<{ exitCode: number; stdout: string; stderr: string; curlArguments: string }> {
		const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'flow-sandbox-renew-'));
		roots.push(directory);
		const scriptPath = path.join(directory, 'renew-auth.sh');
		fs.writeFileSync(scriptPath, RenewProcessScript.render(41234), { mode: 0o755 });
		const binDirectory = path.join(directory, 'bin');
		fs.mkdirSync(binDirectory);
		const argumentsFile = path.join(directory, 'curl-arguments.txt');
		fs.writeFileSync(
			path.join(binDirectory, 'curl'),
			[
				'#!/bin/bash',
				`printf '%s\\n' "$@" > '${argumentsFile.replace(/\\/g, '/')}'`,
				'out=""',
				'while [ $# -gt 0 ]; do if [ "$1" = "-o" ]; then out="$2"; fi; shift; done',
				'if [ "${FAKE_CURL_EXIT:-0}" != "0" ]; then echo "curl: (7) Failed to connect" >&2; exit "$FAKE_CURL_EXIT"; fi',
				'printf "%s" "$FAKE_CURL_BODY" > "$out"',
				'printf "%s" "$FAKE_CURL_STATUS"',
				'',
			].join('\n'),
			{ mode: 0o755 }
		);
		const env: NodeJS.ProcessEnv = {
			...process.env,
			PATH: `${binDirectory}${path.delimiter}${process.env.PATH ?? ''}`,
			FAKE_CURL_STATUS: options.curlStatus ?? '200',
			FAKE_CURL_BODY: options.curlBody ?? '{"ok":true}',
			FAKE_CURL_EXIT: String(options.curlExit ?? 0),
		};
		delete env[CREDENTIAL_TOKEN_VARIABLE];
		if (options.token !== undefined) env[CREDENTIAL_TOKEN_VARIABLE] = options.token;

		const result = await runner.run({
			command: 'bash',
			args: [scriptPath.replace(/\\/g, '/'), ...options.args],
			env,
			timeoutMs: 30_000,
		});
		const curlArguments = fs.existsSync(argumentsFile) ? fs.readFileSync(argumentsFile, 'utf8') : '';
		return { ...result, curlArguments };
	}

	it('has valid bash syntax', async () => {
		const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'flow-sandbox-renew-'));
		roots.push(directory);
		const scriptPath = path.join(directory, 'script.sh');
		fs.writeFileSync(scriptPath, RenewProcessScript.render(41234));

		const result = await runner.run({ command: 'bash', args: ['-n', scriptPath.replace(/\\/g, '/')], timeoutMs: 30_000 });

		expect(result).toEqual({ exitCode: 0, stdout: '', stderr: '' });
	});

	it('exits 0 silently on 200 and sent a POST with the alias and the bearer', async () => {
		const result = await run({ args: ['claude'], token: 'flow-ph-placeholder' });

		expect(result.exitCode).toBe(0);
		expect(result.stdout).toBe('');
		expect(result.curlArguments.split('\n')).toEqual(
			expect.arrayContaining([
				'-X',
				'POST',
				'Authorization: Bearer flow-ph-placeholder',
				'http://host.docker.internal:41234/renew?profile=claude',
			])
		);
	});

	it('exits 1 with the endpoint message on a non-200 status (503 failed renewal, 404 no renewer), an unreachable endpoint, a missing token and a bad alias', async () => {
		const [failed, notConfigured, unreachable, noToken, badAlias] = await Promise.all([
			run({
				args: ['claude'],
				token: 't',
				curlStatus: '503',
				curlBody: '{"error":{"code":"sso-renewal-failed","message":"renewer failed (details: /tmp/wrapper.log)"}}',
			}),
			run({ args: ['claude'], token: 't', curlStatus: '404', curlBody: '{"error":{"code":"renew-not-configured"}}' }),
			run({ args: ['claude'], token: 't', curlExit: 7 }),
			run({ args: ['claude'] }),
			run({ args: ['a b'], token: 't' }),
		]);

		expect(failed.exitCode).toBe(1);
		expect(failed.stderr).toContain('flow renew: the credential endpoint answered HTTP 503');
		expect(failed.stderr).toContain('/tmp/wrapper.log');
		expect(notConfigured.exitCode).toBe(1);
		expect(notConfigured.stderr).toContain('HTTP 404');
		expect(unreachable.exitCode).toBe(1);
		expect(unreachable.stderr).toContain('cannot reach the credential endpoint on host.docker.internal:41234');
		expect(noToken.exitCode).toBe(1);
		expect(noToken.stderr).toContain(`${CREDENTIAL_TOKEN_VARIABLE} is not set`);
		expect(noToken.curlArguments).toBe('');
		expect(badAlias.exitCode).toBe(1);
		expect(badAlias.stderr).toContain('expected a profile alias');
		expect(badAlias.curlArguments).toBe('');
	});
});
