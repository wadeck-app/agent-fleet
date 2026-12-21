import { CREDENTIAL_TOKEN_VARIABLE } from './CredentialProcessScript';
import { SandboxError } from './SandboxError';
import type { SandboxRuntime } from './SandboxRuntime';

export interface CredentialSubstitutionRequest {
	sandbox: string;
	endpointPort: number;
	/** The placeholder the VM holds; the sbx proxy must swap it for the real secret on the way out. */
	placeholder: string;
}

const ACCEPTED_STATUSES = new Set(['200', '204']);

/**
 * Preparation-time proof that the sbx proxy substitutes the credential placeholder: runs, in the sandbox, the same
 * request as the credential_process script (curl to `host.docker.internal:<port>` with `Authorization: Bearer
 * $FLOW_CREDENTIAL_TOKEN`, through the VM's own proxy settings) against the bearer-only `/ping` of the endpoint.
 * 200/204 means the endpoint saw the real secret. Anything else throws: no silent fallback, no skipped check.
 */
export class CredentialSubstitutionCheck {
	constructor(private readonly runtime: SandboxRuntime) {}

	async verify(request: CredentialSubstitutionRequest): Promise<void> {
		const { sandbox, endpointPort } = request;
		const result = await this.runtime.exec({
			sandbox,
			// The port is a positional argument and bash expands the token from the environment: nothing is spliced into the script text.
			command: [
				'bash',
				'-c',
				`curl -sS -m 30 -o /dev/null -w '%{http_code}' -H "Authorization: Bearer \${${CREDENTIAL_TOKEN_VARIABLE}}" "http://host.docker.internal:$1/ping"`,
				'flow-credential-check',
				String(endpointPort),
			],
			env: { [CREDENTIAL_TOKEN_VARIABLE]: request.placeholder },
		});
		if (result.exitCode !== 0) {
			throw new SandboxError(
				'command-failed',
				`The credential check in sandbox "${sandbox}" could not reach the credential endpoint (curl exit code ${result.exitCode}): ${result.stderr.trim() || '(no error output)'}. ` +
					`Check that the wrapper is running, that the network rule localhost:${endpointPort} is in place and that the VM has curl.`,
				{ sandbox, exitCode: result.exitCode, stderr: result.stderr }
			);
		}
		const status = result.stdout.trim();
		if (ACCEPTED_STATUSES.has(status)) return;
		throw new SandboxError(
			'command-failed',
			`The sbx proxy of sandbox "${sandbox}" did not substitute the credential placeholder: the credential endpoint answered HTTP ${status || '(no status)'} to GET /ping sent with the placeholder as bearer. ` +
				'The wrapper log has the endpoint side (a "still a placeholder" warning means the request arrived unsubstituted). ' +
				'No credential is available to this sandbox, so it was not prepared; report it with the output of `sbx version`.',
			{ sandbox }
		);
	}
}
