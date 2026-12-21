import { describe, expect, it } from 'vitest';

import { CredentialSubstitutionCheck } from './CredentialSubstitutionCheck';
import { FakeClock } from './FakeClock';
import { type FakeExecHandler, FakeSandboxRuntime } from './FakeSandboxRuntime';
import type { ExecRequest } from './SandboxRuntime';
import { rejection } from './testing/ExpectedFailures';

const PLACEHOLDER = 'kkphfixedplaceholder0123456789ab';

async function runtimeWith(execHandler: FakeExecHandler): Promise<FakeSandboxRuntime> {
	const runtime = new FakeSandboxRuntime({ clock: new FakeClock(), execHandler });
	await runtime.create({ name: 'box-1', agent: 'claude', mounts: [{ hostPath: '/w' }], cpus: 2, memory: '2g' });
	return runtime;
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

			await new CredentialSubstitutionCheck(runtime).verify(request);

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

			const error = await rejection(new CredentialSubstitutionCheck(runtime).verify(request));

			expect(error.kind, status).toBe('command-failed');
			expect(error.message, status).toContain('sandbox "box-1"');
			expect(error.message, status).toContain('did not substitute the credential placeholder');
			expect(error.message, status).toContain(`HTTP ${status}`);
			expect(error.message, status).not.toContain(PLACEHOLDER);
		}
	});

	it('refuses any other status and a curl failure, with what the VM said', async () => {
		const other = await runtimeWith(() => ({ exitCode: 0, stdout: '502', stderr: '' }));
		const otherError = await rejection(new CredentialSubstitutionCheck(other).verify(request));
		expect(otherError.message).toContain('HTTP 502');
		expect(otherError.message).toContain('sandbox "box-1"');

		const unreachable = await runtimeWith(() => ({
			exitCode: 7,
			stdout: '',
			stderr: 'curl: (7) Failed to connect to host.docker.internal port 41234',
		}));
		const unreachableError = await rejection(new CredentialSubstitutionCheck(unreachable).verify(request));
		expect(unreachableError.kind).toBe('command-failed');
		expect(unreachableError.message).toContain('exit code 7');
		expect(unreachableError.message).toContain('Failed to connect to host.docker.internal port 41234');
		expect(unreachableError.message).toContain('localhost:41234');
	});
});
