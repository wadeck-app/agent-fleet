import { getBareErrorMessage } from 'shared-common/utils/getBareErrorMessage';

import { AwsCredentialError, type CredentialSource } from '../aws/AwsCredentialExporter';
import type { Clock } from '../timing/Clock';
import { describeError } from '../common/ErrorText';
import type { ModelTool } from '../runtime/ModelTool';
import type { ProfileAliases } from '../aws/ProfileAliases';
import type { RenewingCredentialSource } from '../credentials/RenewingCredentialSource';
import type { Scheduler } from '../timing/Scheduler';

export type ReadinessAnswer =
	{ ready: true } | { ready: false; reason: string; message: string; retryAfterSeconds: number };

export interface ProfileReadinessCheckOptions {
	aliases: ProfileAliases;
	credentialSource: CredentialSource;
	clock: Clock;
	scheduler: Scheduler;
	/** One line per check (profile names only, never credentials). */
	log: (line: string) => void;
	/** Limit of one credential resolution. Default {@link ProfileReadinessCheck.CHECK_TIMEOUT_MS}. */
	timeoutMs?: number;
	/**
	 * The SSO renewer (ssoRenewCommand), shared with the credential endpoint. Absent = an expired session is only reported.
	 * Its `renew` is started in the background, never awaited by the check.
	 */
	renewer?: Pick<RenewingCredentialSource, 'renew' | 'status'>;
}

/**
 * "Are you ready for this step?": a model step is ready when the credentials of its tool's host profile resolve
 * (`aws configure export-credentials`, through the injected source). The check itself starts nothing: it only calls the source.
 * The check never logs in itself. An expired session is reported as `sso-expired`; when a `renewer` (ssoRenewCommand) is given,
 * the first `sso-expired` starts it IN THE BACKGROUND (never awaited: the 8 s limit holds; single-flight, 120 s limit and 60 s
 * backoff are RenewingCredentialSource's) and the answers become `sso-renewing` while it runs, then ready once the export works,
 * or `sso-renewal-failed` (cause, backoff left, `aws sso login --profile <p>` hint) during the backoff. A session still expired
 * within {@link RENEWED_GRACE_MS} of a successful renewal is also `sso-renewal-failed` (no renewer run per poll).
 *
 * - A script step (no tool) is ready without any AWS call.
 * - A tool without alias makes `ProfileAliases.aliasFor` throw a SandboxError; it propagates unchanged (that
 *   is a source misconfiguration, the early check's job, never mapped to a readiness reason).
 * - Failures: `sso-expired` (the exporter's own text), `check-timeout` (no answer within the limit),
 *   `aws-credentials-unavailable` (any other exporter failure, with the exporter's own message). Any other
 *   error type is rethrown.
 * - A positive result is cached per host profile for {@link CACHE_MS}; a negative one never is. Concurrent
 *   checks of one profile share one call. A call that ended after the timeout is ignored (no cache, no stuck entry).
 * - Credentials returned by the source are discarded at once and never logged or put in a message.
 */
export class ProfileReadinessCheck {
	/** A positive answer is reused for this long (ms, clock based). */
	static readonly CACHE_MS = 15_000;
	/** `retryAfterSeconds` of every not-ready answer, also those ReadinessResponder gives for its own failures. */
	static readonly RETRY_AFTER_SECONDS = 30;
	/**
	 * Default limit (ms) of one credential resolution: the AWS CLI child is killed by its runner at that
	 * moment and the answer is `check-timeout`, so a browser or device-code prompt cannot hold the answer.
	 * The flow owner caps one check at 8 s; the `timeoutMs` option overrides it.
	 */
	static readonly CHECK_TIMEOUT_MS = 8000;
	static readonly SSO_EXPIRED = 'sso-expired';
	/** The configured renewer is running: wait. */
	static readonly SSO_RENEWING = 'sso-renewing';
	/** The renewer failed (or did not help): the message names the cause, the backoff left and the `aws sso login` fix. */
	static readonly SSO_RENEWAL_FAILED = 'sso-renewal-failed';
	/** After a successful renewal, a session still expired is a failure for this long (ms), not a new renewer run. */
	static readonly RENEWED_GRACE_MS = 60_000;

	private readonly timeoutMs: number;
	private readonly readyUntil = new Map<string, number>();
	private readonly renewedAt = new Map<string, number>();
	private readonly inFlight = new Map<string, Promise<ReadinessAnswer>>();

	constructor(private readonly options: ProfileReadinessCheckOptions) {
		this.timeoutMs = options.timeoutMs ?? ProfileReadinessCheck.CHECK_TIMEOUT_MS;
	}

	async check(request: { tool?: ModelTool }): Promise<ReadinessAnswer> {
		if (request.tool === undefined) {
			return { ready: true };
		}
		const alias = this.options.aliases.aliasFor(request.tool);
		const hostProfile = this.options.aliases.hostProfiles()[alias] as string;

		const validUntil = this.readyUntil.get(hostProfile);
		if (validUntil !== undefined) {
			if (this.options.clock.now() < validUntil) {
				return { ready: true };
			}
			this.readyUntil.delete(hostProfile);
		}
		const running = this.inFlight.get(hostProfile);
		if (running !== undefined) {
			return running;
		}
		// A renewal already running or refused (backoff) is answered at once, without asking the AWS CLI again.
		const renewalAnswer = this.renewalAnswer(hostProfile);
		if (renewalAnswer !== undefined) {
			return renewalAnswer;
		}

		const started = this.resolve(hostProfile).finally(() => {
			if (this.inFlight.get(hostProfile) === started) {
				this.inFlight.delete(hostProfile);
			}
		});
		this.inFlight.set(hostProfile, started);
		return started;
	}

	private resolve(hostProfile: string): Promise<ReadinessAnswer> {
		return new Promise<ReadinessAnswer>((resolve, reject) => {
			let answered = false;
			const answer = (value: ReadinessAnswer): void => {
				if (answered) {
					return;
				}
				answered = true;
				cancelTimer();
				this.options.log(`readiness of profile "${hostProfile}": ${value.ready ? 'ready' : value.reason}`);
				resolve(value);
			};
			const cancelTimer = this.options.scheduler.schedule(this.timeoutMs, () =>
				answer(this.timedOut(hostProfile))
			);

			this.options.credentialSource.export(hostProfile, { timeoutMs: this.timeoutMs }).then(
				() => {
					// The credentials are not even bound to a name: only the fact that they resolved matters.
					if (answered) {
						return;
					}
					this.readyUntil.set(hostProfile, this.options.clock.now() + ProfileReadinessCheck.CACHE_MS);
					answer({ ready: true });
				},
				(error: unknown) => {
					if (answered) {
						// Late failure of a call already answered as a timeout: nothing left to tell the caller.
						this.options.log(
							`readiness of profile "${hostProfile}": late failure ignored after the timeout`
						);
						return;
					}
					try {
						answer(this.notReady(hostProfile, error));
					} catch (unexpected) {
						answered = true;
						cancelTimer();
						reject(unexpected);
					}
				}
			);
		});
	}

	private notReady(hostProfile: string, error: unknown): ReadinessAnswer {
		if (!(error instanceof AwsCredentialError)) {
			throw error;
		}
		switch (error.code) {
			case 'sso-expired':
				return this.expired(hostProfile, getBareErrorMessage(error));
			case 'timeout':
				return this.timedOut(hostProfile);
			case 'profile-not-found':
			case 'aws-missing':
			case 'aws-failed':
			case 'aws-output-invalid':
				return this.refusal('aws-credentials-unavailable', getBareErrorMessage(error));
			default:
				throw error;
		}
	}

	/** The exporter says `sso-expired`: without renewer the answer is that; with one, the renewal starts in the background. */
	private expired(hostProfile: string, exporterMessage: string): ReadinessAnswer {
		const renewer = this.options.renewer;
		if (renewer === undefined) {
			return this.refusal(ProfileReadinessCheck.SSO_EXPIRED, exporterMessage);
		}
		const renewedAt = this.renewedAt.get(hostProfile);
		if (renewedAt !== undefined) {
			const remainingMs = ProfileReadinessCheck.RENEWED_GRACE_MS - (this.options.clock.now() - renewedAt);
			if (remainingMs > 0) {
				return this.renewalFailed(
					hostProfile,
					'the renewer succeeded but the session is still expired',
					remainingMs
				);
			}
			this.renewedAt.delete(hostProfile);
		}
		// Not awaited: the check keeps its limit. RenewingCredentialSource is single-flight and backs off after a failure.
		renewer.renew(hostProfile).then(
			failure => {
				if (failure === undefined) {
					this.renewedAt.set(hostProfile, this.options.clock.now());
				}
				this.options.log(
					`SSO renewal of profile "${hostProfile}": ${failure === undefined ? 'renewed' : 'failed'}`
				);
			},
			(error: unknown) =>
				this.options.log(`SSO renewal of profile "${hostProfile}" crashed: ${describeError(error)}`)
		);
		return this.renewalAnswer(hostProfile) ?? this.renewing(hostProfile);
	}

	/** The answer of a renewal that runs or is in backoff, undefined when the renewer is absent or free. */
	private renewalAnswer(hostProfile: string): ReadinessAnswer | undefined {
		const status = this.options.renewer?.status(hostProfile);
		if (status === undefined) {
			return undefined;
		}
		switch (status.state) {
			case 'idle':
				return undefined;
			case 'running':
				return this.renewing(hostProfile);
			case 'backoff':
				return this.renewalFailed(hostProfile, status.cause, status.remainingMs);
			default:
				throw new Error(`Unknown renewal state: ${JSON.stringify(status)}`);
		}
	}

	private renewing(hostProfile: string): ReadinessAnswer {
		return this.refusal(
			ProfileReadinessCheck.SSO_RENEWING,
			`The AWS SSO session of profile "${hostProfile}" has expired: the configured renewer is renewing it. The step starts as soon as it succeeds; nothing to do unless it fails.`
		);
	}

	private renewalFailed(hostProfile: string, cause: string, remainingMs: number): ReadinessAnswer {
		return this.refusal(
			ProfileReadinessCheck.SSO_RENEWAL_FAILED,
			`The AWS SSO session of profile "${hostProfile}" has expired and the configured renewer did not renew it: ${cause}. Run "aws sso login --profile ${hostProfile}" in a terminal; the renewer is not started again for ${Math.ceil(remainingMs / 1000)} s.`
		);
	}

	private timedOut(hostProfile: string): ReadinessAnswer {
		const seconds = this.timeoutMs / 1000;
		return this.refusal(
			'check-timeout',
			`The AWS CLI did not answer within ${seconds} s for profile "${hostProfile}" (a device-code or browser prompt may be waiting). Run "aws sso login --profile ${hostProfile}" in a terminal, then retry. The wrapper never logs in by itself.`
		);
	}

	private refusal(reason: string, message: string): ReadinessAnswer {
		return { ready: false, reason, message, retryAfterSeconds: ProfileReadinessCheck.RETRY_AFTER_SECONDS };
	}
}
