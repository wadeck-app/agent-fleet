import { describe, expect, it } from 'vitest';

import { CredentialSubstitutionCheck, type CredentialSubstitutionCheckOptions } from './CredentialSubstitutionCheck';
import { FakeClock } from '../timing/FakeClock';
import { type FakeExecHandler, FakeSandboxRuntime } from '../runtime/FakeSandboxRuntime';
import type { ExecRequest } from '../SandboxRuntime';
import { rejection } from '../testing/checks/ExpectedFailures';
import { RecordingSandboxLog } from '../testing/doubles/RecordingSandboxLog';

const PLACEHOLDER = 'kkphfixedplaceholder0123456789ab';

async function runtimeWith(execHandler: FakeExecHandler): Promise<FakeSandboxRuntime> {
	const runtime = new FakeSandboxRuntime({ clock: new FakeClock(), execHandler });
	await runtime.create({ name: 'box-1', agent: 'claude', mounts: [{ hostPath: '/w' }], cpus: 2, memory: '2g' });
	return runtime;
}

/** A check whose sleep only moves a fake clock: retries never wait for real. */
function fastCheck(runtime: FakeSandboxRuntime, options: CredentialSubstitutionCheckOptions = {}) {
	const clock = new FakeClock();
	return new CredentialSubstitutionCheck(runtime, {
		clock,
		sleep: milliseconds => {
			clock.advance(milliseconds);
			return Promise.resolve();
		},
		...options,
	});
}

const request = { sandbox: 'box-1', endpointPort: 41234, placeholder: PLACEHOLDER };

describe('CredentialSubstitutionCheck', () => {
	it('asks /ping of the endpoint from the VM with the placeholder in the environment only, and accepts 200 and 204', async () => {
		for (const status of ['200', '204']) {
			const seen: ExecRequest[] = [];
			const runtime = await runtimeWith(execRequest => {
				seen.push(execRequest);
				return { exitCode: 0, stdout: status, stderr: '' };
			});

			await fastCheck(runtime).verify(request);

			expect(seen, status).toHaveLength(1);
			const [call] = seen;
			expect(call?.sandbox).toBe('box-1');
			expect(call?.env).toEqual({ FLOW_CREDENTIAL_TOKEN: PLACEHOLDER });
			// The port is a positional argument and bash expands the token from the environment: neither is spliced into the script text.
			expect(call?.command.slice(0, 2)).toEqual(['bash', '-c']);
			expect(call?.command[2]).toContain('Authorization: Bearer ${FLOW_CREDENTIAL_TOKEN}');
			expect(call?.command[2]).toContain('http://host.docker.internal:$1/ping');
			expect(call?.command.slice(3)).toEqual(['flow-credential-check', '41234']);
			expect(JSON.stringify(call?.command)).not.toContain(PLACEHOLDER);
		}
	});

	it('refuses 401 and 403 with an actionable message that names the sandbox, says the placeholder was not substituted, and does not leak it', async () => {
		for (const status of ['401', '403']) {
			const runtime = await runtimeWith(() => ({ exitCode: 0, stdout: status, stderr: '' }));

			const error = await rejection(fastCheck(runtime).verify(request));

			expect(error.kind, status).toBe('command-failed');
			expect(error.message, status).toContain('sandbox "box-1"');
			expect(error.message, status).toContain('did not substitute the credential placeholder');
			expect(error.message, status).toContain(`HTTP ${status}`);
			expect(error.message, status).toContain('plain-HTTP requests get no host-credential substitution');
			expect(error.message, status).toContain('sbx settings set secret.allowPlaintextHTTP localhost');
			expect(error.message, status).toContain('sbx 0.51.0');
			expect(error.message, status).toContain('`sbx version`');
			expect(error.message, status).not.toMatch(/lowercase|upper-case|shape/);
			expect(error.message, status).not.toContain(PLACEHOLDER);
		}
	});

	it('refuses any other status and a curl failure, with what the VM said', async () => {
		const other = await runtimeWith(() => ({ exitCode: 0, stdout: '502', stderr: '' }));
		const otherError = await rejection(fastCheck(other).verify(request));
		expect(otherError.message).toContain('HTTP 502');
		expect(otherError.message).toContain('sandbox "box-1"');

		const unreachable = await runtimeWith(() => ({
			exitCode: 7,
			stdout: '',
			stderr: 'curl: (7) Failed to connect to host.docker.internal port 41234',
		}));
		const unreachableError = await rejection(fastCheck(unreachable).verify(request));
		expect(unreachableError.kind).toBe('command-failed');
		expect(unreachableError.message).toContain('exit code 7');
		expect(unreachableError.message).toContain('Failed to connect to host.docker.internal port 41234');
		expect(unreachableError.message).toContain('localhost:41234');
	});

	describe('retries (FLOW-61: the proxy may need seconds to pick up a new secret)', () => {
		it('succeeds after k failures, stops at once, and logs one info line with the delay and attempts', async () => {
			let attempts = 0;
			const runtime = await runtimeWith(() => {
				attempts++;
				return { exitCode: 0, stdout: attempts <= 3 ? '403' : '204', stderr: '' };
			});
			const log = new RecordingSandboxLog();

			await fastCheck(runtime, { log }).verify(request);

			expect(attempts).toBe(4);
			expect(log.lines).toEqual(['info: credential substitution seen: sandbox=box-1 after=3.0s attempts=4']);
		});

		it('logs the line also when substituted at the first attempt', async () => {
			const runtime = await runtimeWith(() => ({ exitCode: 0, stdout: '200', stderr: '' }));
			const log = new RecordingSandboxLog();

			await fastCheck(runtime, { log }).verify(request);

			expect(log.lines).toEqual(['info: credential substitution seen: sandbox=box-1 after=0.0s attempts=1']);
		});

		it('retries after a curl failure and succeeds', async () => {
			let attempts = 0;
			const runtime = await runtimeWith(() => {
				attempts++;
				return attempts === 1
					? { exitCode: 7, stdout: '', stderr: 'curl: (7) refused' }
					: { exitCode: 0, stdout: '204', stderr: '' };
			});

			await fastCheck(runtime).verify(request);

			expect(attempts).toBe(2);
		});

		it('never substituted: fails after the budget with attempts, elapsed time and the last status, without waiting for real', async () => {
			let attempts = 0;
			const runtime = await runtimeWith(() => {
				attempts++;
				return { exitCode: 0, stdout: '403', stderr: '' };
			});

			const error = await rejection(fastCheck(runtime).verify(request));

			expect(attempts).toBe(16);
			expect(error.message).toContain('did not substitute the credential placeholder');
			expect(error.message).toContain('HTTP 403');
			expect(error.message).toContain('16 attempts');
			expect(error.message).toContain('retried for 15.0 s');
		});

		it('honours timeoutMs and intervalMs', async () => {
			let attempts = 0;
			const runtime = await runtimeWith(() => {
				attempts++;
				return { exitCode: 0, stdout: '403', stderr: '' };
			});

			const error = await rejection(fastCheck(runtime, { timeoutMs: 2000, intervalMs: 500 }).verify(request));

			expect(attempts).toBe(5);
			expect(error.message).toContain('retried for 2.0 s');
		});

		it('curl failing until the end: could-not-reach wording with attempts, elapsed time and the last curl exit and stderr', async () => {
			const runtime = await runtimeWith(() => ({ exitCode: 28, stdout: '', stderr: 'curl: (28) timed out' }));

			const error = await rejection(fastCheck(runtime, { timeoutMs: 3000 }).verify(request));

			expect(error.message).toContain('could not reach the credential endpoint');
			expect(error.message).toContain('curl exit code 28');
			expect(error.message).toContain('timed out');
			expect(error.message).toContain('4 attempts');
			expect(error.message).toContain('retried for 3.0 s');
		});
	});
});
