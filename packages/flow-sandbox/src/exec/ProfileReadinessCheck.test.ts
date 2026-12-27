import { describe, expect, it } from 'vitest';

import {
	AwsCredentialError,
	type AwsProcessCredentials,
	type CredentialExportOptions,
	type CredentialSource,
} from '../aws/AwsCredentialExporter';
import type { CommandRunResult } from '../runtime/CommandRunner';
import { FakeClock } from '../timing/FakeClock';
import { FakeScheduler } from '../timing/FakeScheduler';
import { ProfileAliases } from '../aws/ProfileAliases';
import { RenewingCredentialSource } from '../credentials/RenewingCredentialSource';
import { SandboxError } from '../common/SandboxError';
import { RecordingSandboxLog } from '../testing/doubles/RecordingSandboxLog';
import { ScriptedCommandRunner } from '../testing/doubles/ScriptedCommandRunner';
import { ProfileReadinessCheck } from './ProfileReadinessCheck';

const OK: CommandRunResult = { exitCode: 0, stdout: '', stderr: '' };
const SECRET ='super-secret-access-key-value';
const CREDENTIALS: AwsProcessCredentials = {
	Version: 1,
	AccessKeyId: 'ASIAFAKEKEYID',
	SecretAccessKey: SECRET,
	SessionToken: 'fake-session-token',
};

class FakeSource implements CredentialSource {
	readonly calls: string[] = [];
	readonly timeouts: Array<number | undefined> = [];
	private readonly pending: Array<() => void> = [];
	/** Per host profile: the error to throw (undefined = succeed). */
	readonly failures = new Map<string, unknown>();
	hold = false;

	async export(hostProfile: string, options?: CredentialExportOptions): Promise<AwsProcessCredentials> {
		this.calls.push(hostProfile);
		this.timeouts.push(options?.timeoutMs);
		if (this.hold) await new Promise<void>(resolve => this.pending.push(resolve));
		const failure = this.failures.get(hostProfile);
		if (failure !== undefined) throw failure;
		return { ...CREDENTIALS };
	}

	release(): void {
		for (const resolve of this.pending.splice(0)) resolve();
	}
}

function setup(entries = ['claude=host-claude', 'codex=host-codex']) {
	const source = new FakeSource();
	const clock = new FakeClock(1000);
	const scheduler = new FakeScheduler(clock);
	const logs: string[] = [];
	const check = new ProfileReadinessCheck({
		aliases: ProfileAliases.parse(entries),
		credentialSource: source,
		clock,
		scheduler,
		log: line => logs.push(line),
	});
	return { source, clock, scheduler, logs, check };
}

const expired = (profile: string) =>
	new AwsCredentialError(
		'sso-expired',
		`The AWS SSO session of profile "${profile}" has expired or was never started. Run "aws sso login --profile ${profile}" on the host, then retry. The wrapper never logs in by itself.`
	);

/** Lets the promise callbacks queued so far run. */
async function flush(): Promise<void> {
	for (let turn = 0; turn < 5; turn++) await Promise.resolve();
}

describe('ProfileReadinessCheck', () => {
	it('is ready when the credentials of the tool profile resolve, and asks for that host profile only', async () => {
		const { source, check } = setup();
		expect(await check.check({ tool: 'claude' })).toEqual({ ready: true });
		expect(source.calls).toEqual(['host-claude']);
	});

	it('makes no AWS call for a script step', async () => {
		const { source, scheduler, check } = setup();
		expect(await check.check({})).toEqual({ ready: true });
		expect(source.calls).toEqual([]);
		expect(scheduler.pendingCount).toBe(0);
	});

	it('maps an expired SSO session to sso-expired with the exporter text and the retry delay', async () => {
		const { source, check } = setup();
		source.failures.set('host-claude', expired('host-claude'));
		expect(await check.check({ tool: 'claude' })).toEqual({
			ready: false,
			reason: 'sso-expired',
			message:
				'The AWS SSO session of profile "host-claude" has expired or was never started. Run "aws sso login --profile host-claude" on the host, then retry. The wrapper never logs in by itself.',
			retryAfterSeconds: 30,
		});
		expect(ProfileReadinessCheck.RETRY_AFTER_SECONDS).toBe(30);
	});

	it('never runs a renewer it was not given (the option is absent): an expired session is only reported', async () => {
		const { source, check } = setup();
		source.failures.set('host-claude', expired('host-claude'));
		// The renewing decorator the credential endpoint is given; the check does not receive it.
		const runner = new ScriptedCommandRunner();
		new RenewingCredentialSource({
			inner: source,
			commandRunner: runner,
			argv: ['/opt/sso', '--profile', '{profile}'],
			log: new RecordingSandboxLog(),
		});

		const result = await check.check({ tool: 'claude' });

		expect(result).toMatchObject({ ready: false, reason: 'sso-expired' });
		expect(runner.requests).toEqual([]);
	});

	it.each(['profile-not-found', 'aws-missing', 'aws-failed', 'aws-output-invalid'] as const)(
		'maps the exporter failure %s to aws-credentials-unavailable with the exporter message',
		async code => {
			const { source, check } = setup();
			source.failures.set('host-claude', new AwsCredentialError(code, `do this: ${code}`));
			expect(await check.check({ tool: 'claude' })).toEqual({
				ready: false,
				reason: 'aws-credentials-unavailable',
				message: `do this: ${code}`,
				retryAfterSeconds: 30,
			});
		}
	);

	it('rethrows an error that is not an AwsCredentialError instead of mapping it', async () => {
		const { source, check } = setup();
		const boom = new Error('unexpected');
		source.failures.set('host-claude', boom);
		await expect(check.check({ tool: 'claude' })).rejects.toBe(boom);
	});

	it('lets the SandboxError of a tool without alias propagate, without any AWS call', async () => {
		const { source, check } = setup(['claude=host-claude', 'codex=host-codex']);
		await expect(check.check({ tool: 'opencode' })).rejects.toBeInstanceOf(SandboxError);
		expect(source.calls).toEqual([]);
	});

	it('caches a positive result for 15 s and asks again after', async () => {
		const { source, clock, check } = setup();
		await check.check({ tool: 'claude' });
		clock.advance(14_999);
		await check.check({ tool: 'claude' });
		expect(source.calls).toHaveLength(1);
		clock.advance(1);
		await check.check({ tool: 'claude' });
		expect(source.calls).toHaveLength(2);
		expect(ProfileReadinessCheck.CACHE_MS).toBe(15_000);
	});

	it('never caches a negative: the next ask succeeds right after the login', async () => {
		const { source, check } = setup();
		source.failures.set('host-claude', expired('host-claude'));
		expect((await check.check({ tool: 'claude' })).ready).toBe(false);
		source.failures.delete('host-claude');
		expect(await check.check({ tool: 'claude' })).toEqual({ ready: true });
		expect(source.calls).toHaveLength(2);
	});

	it('shares one in-flight call between concurrent checks of the same profile', async () => {
		const { source, check } = setup();
		source.hold = true;
		const all = Promise.all([
			check.check({ tool: 'claude' }),
			check.check({ tool: 'claude' }),
			check.check({ tool: 'claude' }),
		]);
		await flush();
		source.release();
		expect(await all).toEqual([{ ready: true }, { ready: true }, { ready: true }]);
		expect(source.calls).toHaveLength(1);
	});

	it('shares a failing in-flight call, then asks again (the failure is not kept)', async () => {
		const { source, check } = setup();
		source.hold = true;
		source.failures.set('host-claude', expired('host-claude'));
		const both = Promise.all([check.check({ tool: 'claude' }), check.check({ tool: 'claude' })]);
		await flush();
		source.release();
		const results = await both;
		expect(results.every(result => !result.ready)).toBe(true);
		expect(source.calls).toHaveLength(1);
		source.hold = false;
		source.failures.clear();
		expect(await check.check({ tool: 'claude' })).toEqual({ ready: true });
	});

	it('judges each tool by its own alias: an expired claude does not block codex', async () => {
		const { source, check } = setup();
		source.failures.set('host-claude', expired('host-claude'));
		expect((await check.check({ tool: 'claude' })).ready).toBe(false);
		expect(await check.check({ tool: 'codex' })).toEqual({ ready: true });
		expect(source.calls).toEqual(['host-claude', 'host-codex']);
	});

	it('never puts a credential value in a result or in the log', async () => {
		const { source, logs, check } = setup();
		const ok = await check.check({ tool: 'claude' });
		source.failures.set('host-codex', expired('host-codex'));
		const bad = await check.check({ tool: 'codex' });
		const everything = JSON.stringify([ok, bad, logs]);
		for (const value of [SECRET, CREDENTIALS.AccessKeyId, CREDENTIALS.SessionToken as string]) {
			expect(everything).not.toContain(value);
		}
		expect(logs.length).toBeGreaterThan(0);
	});

	describe('SSO renewal in the background', () => {
		const FAILED = { exitCode: 2, stdout: '', stderr: 'denied by policy' };

		function renewerSetup() {
			const source = new FakeSource();
			const clock = new FakeClock(1000);
			const scheduler = new FakeScheduler(clock);
			const releases: Array<(result: CommandRunResult) => void> = [];
			// Every renewer run waits until the test finishes it: no real process, no real sleep.
			const runner = new ScriptedCommandRunner(
				[],
				() => new Promise<CommandRunResult>(resolve => releases.push(resolve))
			);
			const renewing = new RenewingCredentialSource({
				inner: source,
				commandRunner: runner,
				argv: ['/opt/sso', '--profile', '{profile}'],
				log: new RecordingSandboxLog(),
				now: () => clock.now(),
			});
			const check = new ProfileReadinessCheck({
				aliases: ProfileAliases.parse(['claude=host-claude', 'codex=host-codex']),
				credentialSource: source,
				clock,
				scheduler,
				log: () => undefined,
				renewer: renewing,
			});
			source.failures.set('host-claude', expired('host-claude'));
			/** Ends the oldest running renewer; a success also makes the session valid. */
			const finishRenewer = async (result: CommandRunResult): Promise<void> => {
				if (result.exitCode === 0) source.failures.delete('host-claude');
				releases.shift()?.(result);
				await flush();
			};
			return { source, clock, scheduler, runner, check, finishRenewer };
		}

		it('answers sso-renewing, then ready once the renewer succeeded', async () => {
			const { runner, check, finishRenewer } = renewerSetup();

			const first = await check.check({ tool: 'claude' });
			expect(first).toMatchObject({
				ready: false,
				reason: 'sso-renewing',
				retryAfterSeconds: 30,
			});
			expect((first as { message: string }).message).toContain('"host-claude"');
			expect(runner.requests).toHaveLength(1);
			expect(runner.requests[0]).toMatchObject({ command: '/opt/sso', args: ['--profile', 'host-claude'] });

			await finishRenewer(OK);
			expect(await check.check({ tool: 'claude' })).toEqual({ ready: true });
			expect(runner.requests).toHaveLength(1);
		});

		it('runs one renewer for N polls while it renews, and does not ask the AWS CLI again meanwhile', async () => {
			const { source, clock, runner, check } = renewerSetup();
			await check.check({ tool: 'claude' });
			for (let poll = 0; poll < 5; poll++) {
				clock.advance(30_000);
				expect(await check.check({ tool: 'claude' })).toMatchObject({ reason: 'sso-renewing' });
			}
			expect(runner.requests).toHaveLength(1);
			expect(source.calls).toEqual(['host-claude']);
		});

		it('answers sso-renewal-failed with the cause, the backoff left and the login hint after a renewer failure', async () => {
			const { clock, check, finishRenewer } = renewerSetup();
			await check.check({ tool: 'claude' });
			await finishRenewer(FAILED);

			clock.advance(20_000);
			const failed = (await check.check({ tool: 'claude' })) as { reason: string; message: string; retryAfterSeconds: number };
			expect(failed.reason).toBe('sso-renewal-failed');
			expect(failed.retryAfterSeconds).toBe(30);
			expect(failed.message).toContain('"host-claude"');
			expect(failed.message).toContain('exit code 2: denied by policy');
			expect(failed.message).toContain('aws sso login --profile host-claude');
			expect(failed.message).toContain('not started again for 40 s');
		});

		it('starts no new renewer before 60 s after a failure, and one after', async () => {
			const { clock, runner, check, finishRenewer } = renewerSetup();
			await check.check({ tool: 'claude' });
			await finishRenewer(FAILED);

			clock.advance(59_999);
			expect(await check.check({ tool: 'claude' })).toMatchObject({ reason: 'sso-renewal-failed' });
			expect(runner.requests).toHaveLength(1);

			clock.advance(1);
			expect(await check.check({ tool: 'claude' })).toMatchObject({ reason: 'sso-renewing' });
			expect(runner.requests).toHaveLength(2);
		});

		it('does not rerun the renewer per poll when it succeeded but the session is still expired', async () => {
			const { source, clock, runner, check, finishRenewer } = renewerSetup();
			await check.check({ tool: 'claude' });
			// Succeeds without fixing the session: the failure stays in place.
			await finishRenewer(OK);
			source.failures.set('host-claude', expired('host-claude'));

			const answer = (await check.check({ tool: 'claude' })) as { reason: string; message: string };
			expect(answer.reason).toBe('sso-renewal-failed');
			expect(answer.message).toContain('still expired');
			expect(answer.message).toContain('aws sso login --profile host-claude');
			expect(runner.requests).toHaveLength(1);

			clock.advance(ProfileReadinessCheck.RENEWED_GRACE_MS);
			expect(await check.check({ tool: 'claude' })).toMatchObject({ reason: 'sso-renewing' });
			expect(runner.requests).toHaveLength(2);
		});

		it('answers within the 8 s limit of fake time while the renewer is still running (never awaited)', async () => {
			const { clock, scheduler, check } = renewerSetup();
			const started = clock.now();
			const answer = await check.check({ tool: 'claude' });
			expect(answer).toMatchObject({ reason: 'sso-renewing' });
			expect(clock.now() - started).toBeLessThanOrEqual(ProfileReadinessCheck.CHECK_TIMEOUT_MS);
			expect(scheduler.pendingCount).toBe(0);
		});

		it('leaves another profile alone: an expired claude renewal does not block codex', async () => {
			const { check } = renewerSetup();
			await check.check({ tool: 'claude' });
			expect(await check.check({ tool: 'codex' })).toEqual({ ready: true });
		});

		it('without a renewer the answer stays sso-expired with the exporter text, whatever the number of polls', async () => {
			const { source, check } = setup();
			source.failures.set('host-claude', expired('host-claude'));
			for (let poll = 0; poll < 3; poll++) {
				expect(await check.check({ tool: 'claude' })).toMatchObject({ reason: 'sso-expired' });
			}
		});
	});

	describe('time bound', () => {
		it('asks the exporter for a 8000 ms limit, so the AWS CLI child is killed by its runner', async () => {
			const { source, check } = setup();
			await check.check({ tool: 'claude' });
			expect(ProfileReadinessCheck.CHECK_TIMEOUT_MS).toBe(8000);
			expect(source.timeouts).toEqual([8000]);
		});

		it('answers check-timeout within 8000 ms of fake time when the call never ends, naming the profile and the login', async () => {
			const { source, clock, scheduler, check } = setup();
			source.hold = true;
			const started = clock.now();
			const answer = check.check({ tool: 'claude' });
			await flush();
			scheduler.advance(7999);
			await flush();
			expect(scheduler.pendingCount).toBe(1);
			scheduler.advance(1);
			const result = await answer;
			expect(clock.now() - started).toBeLessThanOrEqual(8000);
			expect(result).toMatchObject({ ready: false, reason: 'check-timeout', retryAfterSeconds: 30 });
			const message = (result as { message: string }).message;
			expect(message).toContain('"host-claude"');
			expect(message).toContain('8 s');
			expect(message).toContain('aws sso login --profile host-claude');
			expect(message).toContain('never logs in by itself');
		});

		it('maps the exporter timeout (child killed) to the same check-timeout answer', async () => {
			const { source, check } = setup();
			source.failures.set('host-claude', new AwsCredentialError('timeout', 'exporter text'));
			expect(await check.check({ tool: 'claude' })).toMatchObject({ ready: false, reason: 'check-timeout' });
		});

		it('ignores a slow success that arrives after the timeout: nothing is cached and the next ask starts a fresh call', async () => {
			const { source, scheduler, check } = setup();
			source.hold = true;
			const answer = check.check({ tool: 'claude' });
			await flush();
			scheduler.advance(8000);
			expect((await answer).ready).toBe(false);
			source.release();
			await flush();

			source.hold = false;
			expect(await check.check({ tool: 'claude' })).toEqual({ ready: true });
			expect(source.calls).toHaveLength(2);
		});

		it('takes the limit from the timeoutMs option', async () => {
			const source = new FakeSource();
			const clock = new FakeClock(0);
			const scheduler = new FakeScheduler(clock);
			const check = new ProfileReadinessCheck({
				aliases: ProfileAliases.parse(['claude=host-claude']),
				credentialSource: source,
				clock,
				scheduler,
				log: () => undefined,
				timeoutMs: 40_000,
			});
			source.hold = true;
			const answer = check.check({ tool: 'claude' });
			await flush();
			scheduler.advance(39_999);
			expect(scheduler.pendingCount).toBe(1);
			scheduler.advance(1);
			expect(await answer).toMatchObject({ reason: 'check-timeout' });
			expect(source.timeouts).toEqual([40_000]);
		});

		it('cancels the timer when the call ends first', async () => {
			const { scheduler, check } = setup();
			await check.check({ tool: 'claude' });
			expect(scheduler.pendingCount).toBe(0);
		});

		it('does not turn a late unexpected error into an unhandled rejection', async () => {
			const { source, scheduler, check } = setup();
			source.hold = true;
			source.failures.set('host-claude', new Error('late boom'));
			const answer = check.check({ tool: 'claude' });
			await flush();
			scheduler.advance(8000);
			expect((await answer).ready).toBe(false);
			source.release();
			await flush();
		});
	});
});
