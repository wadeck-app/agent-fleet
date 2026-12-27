import type { Clock } from '../timing/Clock';
import { CREDENTIAL_TOKEN_VARIABLE } from './CredentialProcessScript';
import { SandboxError } from '../common/SandboxError';
import type { SandboxLog } from '../common/SandboxLog';
import type { SandboxRuntime } from '../SandboxRuntime';
import { SystemClock } from '../timing/SystemClock';

export interface CredentialSubstitutionRequest {
	sandbox: string;
	endpointPort: number;
	/** The placeholder the VM holds; the sbx proxy must swap it for the real secret on the way out. */
	placeholder: string;
}

export interface CredentialSubstitutionCheckOptions {
	/** Receives the one info line written when the substitution is seen. */
	log?: SandboxLog;
	/** Total budget in milliseconds. Default 15000. */
	timeoutMs?: number;
	/** Pause between attempts in milliseconds. Default 1000. */
	intervalMs?: number;
	/** Injected for tests only; default: the wall clock. */
	clock?: Clock;
	/** Injected for tests only; default: a real timer. */
	sleep?: (milliseconds: number) => Promise<void>;
}

const ACCEPTED_STATUSES = new Set(['200', '204']);

type AttemptOutcome =
	| { kind: 'substituted' }
	| { kind: 'refused'; status: string }
	| { kind: 'unreachable'; exitCode: number; stderr: string };

/**
 * Preparation-time proof that the sbx proxy substitutes the credential placeholder: runs, in the sandbox, the same
 * request as the credential_process script (curl to `host.docker.internal:<port>` with `Authorization: Bearer
 * $FLOW_CREDENTIAL_TOKEN`, through the VM's own proxy settings) against the bearer-only `/ping` of the endpoint.
 * 200/204 means the endpoint saw the real secret. Anything else is retried every second up to 15 s (FLOW-61: the proxy may need seconds to pick up a new secret; the delay itself is not measured), then throws: no silent fallback, no skipped check.
 */
export class CredentialSubstitutionCheck {
	private readonly timeoutMs: number;
	private readonly intervalMs: number;
	private readonly clock: Clock;
	private readonly sleep: (milliseconds: number) => Promise<void>;

	constructor(
		private readonly runtime: SandboxRuntime,
		private readonly options: CredentialSubstitutionCheckOptions = {}
	) {
		this.timeoutMs = options.timeoutMs ?? 15000;
		this.intervalMs = options.intervalMs ?? 1000;
		this.clock = options.clock ?? new SystemClock();
		this.sleep = options.sleep ?? (milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds)));
	}

	async verify(request: CredentialSubstitutionRequest): Promise<void> {
		const { sandbox } = request;
		const startedAt = this.clock.now();
		let attempts = 0;
		for (;;) {
			attempts++;
			const outcome = await this.attempt(request);
			const elapsedMs = this.clock.now() - startedAt;
			if (outcome.kind === 'substituted') {
				this.options.log?.info(
					`credential substitution seen: sandbox=${sandbox} after=${(elapsedMs / 1000).toFixed(1)}s attempts=${attempts}`
				);
				return;
			}
			if (elapsedMs >= this.timeoutMs) {
				throw this.failure(request, outcome, attempts, elapsedMs);
			}
			await this.sleep(this.intervalMs);
		}
	}

	private async attempt(request: CredentialSubstitutionRequest): Promise<AttemptOutcome> {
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
			return { kind: 'unreachable', exitCode: result.exitCode, stderr: result.stderr };
		}
		const status = result.stdout.trim();
		return ACCEPTED_STATUSES.has(status) ? { kind: 'substituted' } : { kind: 'refused', status };
	}

	private failure(
		request: CredentialSubstitutionRequest,
		outcome: Exclude<AttemptOutcome, { kind: 'substituted' }>,
		attempts: number,
		elapsedMs: number
	): SandboxError {
		const { sandbox, endpointPort } = request;
		const retried = `After ${attempts} attempts (retried for ${(elapsedMs / 1000).toFixed(1)} s; the proxy may need seconds to pick up a new secret).`;
		if (outcome.kind === 'unreachable') {
			return new SandboxError(
				'command-failed',
				`The credential check in sandbox "${sandbox}" could not reach the credential endpoint (last curl exit code ${outcome.exitCode}): ${outcome.stderr.trim() || '(no error output)'}. ${retried} ` +
					`Check that the wrapper is running, that the network rule localhost:${endpointPort} is in place and that the VM has curl.`,
				{ sandbox, exitCode: outcome.exitCode, stderr: outcome.stderr }
			);
		}
		return new SandboxError(
			'command-failed',
			`The sbx proxy of sandbox "${sandbox}" did not substitute the credential placeholder: the credential endpoint answered HTTP ${outcome.status || '(no status)'} (last status) to GET /ping sent with the placeholder as bearer. ${retried} ` +
				'The wrapper log has the endpoint side (a "looks like a placeholder of this wrapper" warning means the request arrived unsubstituted). ' +
				'On sbx 0.55.0 plain-HTTP requests get no host-credential substitution (measured, FLOW-66; sbx documents that host credentials are injected only into HTTPS requests), and the credential endpoint is plain HTTP. ' +
				'Two ways out: sbx 0.56.0 or later with `sbx settings set secret.allowPlaintextHTTP localhost` (a host-wide setting; `all` also works, `none` is the default), or sbx 0.51.0 (no such rule). Check which one you run with `sbx version`. ' +
				'No credential is available to this sandbox, so it was not prepared.',
			{ sandbox }
		);
	}
}
