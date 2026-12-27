import { getBareErrorMessage } from 'shared-common/utils/getBareErrorMessage';

import {
	AwsCredentialError,
	type AwsProcessCredentials,
	type CredentialExportOptions,
	type CredentialSource,
} from '../aws/AwsCredentialExporter';
import type { CommandRunner } from '../runtime/CommandRunner';
import { describeError } from '../common/ErrorText';
import type { SandboxLog } from '../common/SandboxLog';

/** Placeholder of the host AWS profile in the renewer arguments. */
export const RENEWER_PROFILE_PLACEHOLDER = '{profile}';

export interface RenewingCredentialSourceOptions {
	/** The source that fails with `sso-expired`. */
	inner: CredentialSource;
	/** Runs the renewer. */
	commandRunner: CommandRunner;
	/** Executable then arguments, no shell; `{profile}` in an argument is replaced by the host profile. At least the executable. */
	argv: readonly string[];
	log: SandboxLog;
	/** Environment of the renewer (the aws one: the real home directory). Default: the environment of this process. */
	env?: NodeJS.ProcessEnv;
	/** Time limit of one renewal; the renewer is killed after it. Default 120 s. */
	timeoutMs?: number;
	/** After a failed renewal, no other one starts for the same profile before this delay (the failure is answered again). Default 60 s. */
	minIntervalAfterFailureMs?: number;
	now?: () => number;
	/** Where the renewer output went, named in the failure message (the wrapper log). */
	logHint?: string;
}

/** Renewer state of one profile: running, refused for `remainingMs` after a failure (`cause`), or free to start. */
export type RenewalStatus =
	{ state: 'idle' } | { state: 'running' } | { state: 'backoff'; cause: string; remainingMs: number };

interface Renewal {
	promise: Promise<string | undefined>;
}

/**
 * Renews an expired AWS SSO session ON DEMAND: when the inner source says `sso-expired`, the configured renewer runs ONCE for
 * that profile (calls arriving meanwhile wait for the same run, whatever their own time limit) and the export is retried ONCE.
 * A failed renewal is remembered for `minIntervalAfterFailureMs`: the same refusal is answered at once, with its cause, instead of
 * starting the renewer again for every request. Without a renewer, nothing changes: the wrapper never logs in by itself.
 *
 * ExecMain wraps the export of HostCredentialEndpoint with it (GET /credentials renews behind the request, for every harness);
 * the readiness check keeps the raw exporter but shares this instance's `renew()` / `status()` (one single-flight and one backoff).
 * The renewer is an operator-configured command (a worker source option), never something a sandbox can name: the VM sends none.
 */
export class RenewingCredentialSource implements CredentialSource {
	private readonly running = new Map<string, Renewal>();
	private readonly failedAt = new Map<string, { at: number; cause: string }>();
	private readonly timeoutMs: number;
	private readonly minIntervalMs: number;
	private readonly now: () => number;

	constructor(private readonly options: RenewingCredentialSourceOptions) {
		if (options.argv.length === 0 || options.argv[0] === '') {
			throw new Error('RenewingCredentialSource needs the renewer executable as the first element of argv.');
		}
		this.timeoutMs = options.timeoutMs ?? 120_000;
		this.minIntervalMs = options.minIntervalAfterFailureMs ?? 60_000;
		this.now = options.now ?? (() => Date.now());
	}

	async export(hostProfile: string, exportOptions?: CredentialExportOptions): Promise<AwsProcessCredentials> {
		try {
			return await this.options.inner.export(hostProfile, exportOptions);
		} catch (error) {
			if (!(error instanceof AwsCredentialError) || error.code !== 'sso-expired') {
				throw error;
			}
			const failure = await this.renew(hostProfile);
			if (failure !== undefined) {
				throw new AwsCredentialError(
					'sso-expired',
					`${getBareErrorMessage(error)} The configured renewer did not renew it: ${failure}${this.options.logHint === undefined ? '' : ` (details: ${this.options.logHint})`}`,
					{ cause: error }
				);
			}
			// ONE retry: a second expiry right after a successful renewal is reported as is, never renewed again.
			return this.options.inner.export(hostProfile, exportOptions);
		}
	}

	/** Where the renewer output went (the wrapper log), for failure messages. */
	get logHint(): string | undefined {
		return this.options.logHint;
	}

	/** What the renewer of the profile is doing right now, without starting anything (readiness check). */
	status(hostProfile: string): RenewalStatus {
		if (this.running.has(hostProfile)) {
			return { state: 'running' };
		}
		const previous = this.failedAt.get(hostProfile);
		if (previous !== undefined) {
			const remainingMs = this.minIntervalMs - (this.now() - previous.at);
			if (remainingMs > 0) {
				return { state: 'backoff', cause: previous.cause, remainingMs };
			}
		}
		return { state: 'idle' };
	}

	/** Runs the renewer once for the profile (single-flight, 60 s backoff after a failure). undefined = renewed; a text = why not. */
	renew(hostProfile: string): Promise<string | undefined> {
		const running = this.running.get(hostProfile);
		if (running !== undefined) {
			return running.promise;
		}
		const previous = this.failedAt.get(hostProfile);
		if (previous !== undefined && this.now() - previous.at < this.minIntervalMs) {
			return Promise.resolve(
				`${previous.cause} (not retried before ${Math.ceil(this.minIntervalMs / 1000)} s have passed)`
			);
		}
		const renewal: Renewal = {
			promise: this.runRenewer(hostProfile).finally(() => {
				this.running.delete(hostProfile);
			}),
		};
		this.running.set(hostProfile, renewal);
		return renewal.promise;
	}

	private async runRenewer(hostProfile: string): Promise<string | undefined> {
		const [command, ...args] = this.options.argv.map(argument =>
			argument.split(RENEWER_PROFILE_PLACEHOLDER).join(hostProfile)
		);
		const { log } = this.options;
		log.info(
			`AWS SSO session of profile "${hostProfile}" expired: running the configured renewer "${command}" once`
		);
		try {
			const result = await this.options.commandRunner.run({
				command: command as string,
				args,
				timeoutMs: this.timeoutMs,
				...(this.options.env === undefined ? {} : { env: this.options.env }),
			});
			if (result.exitCode === 0) {
				this.failedAt.delete(hostProfile);
				log.info(`the renewer "${command}" succeeded for profile "${hostProfile}"`);
				return undefined;
			}
			// The first line only: the renewer output may carry a device code or a URL, never a secret of ours.
			const detail = (result.stderr.trim() || result.stdout.trim()).split(/\r?\n/)[0] ?? '';
			return this.fail(
				hostProfile,
				command as string,
				`exit code ${result.exitCode}${detail === '' ? '' : `: ${detail}`}`
			);
		} catch (error) {
			return this.fail(hostProfile, command as string, describeError(error));
		}
	}

	private fail(hostProfile: string, command: string, cause: string): string {
		const text = `"${command}" failed (${cause})`;
		this.failedAt.set(hostProfile, { at: this.now(), cause: text });
		this.options.log.warn(`AWS SSO renewal of profile "${hostProfile}" failed: ${text}`);
		return text;
	}
}
