import { describe, expect, it } from 'vitest';

import { AwsCredentialError, type AwsProcessCredentials, type CredentialSource } from '../aws/AwsCredentialExporter';
import { RenewingCredentialSource } from './RenewingCredentialSource';
import { RecordingSandboxLog } from '../testing/doubles/RecordingSandboxLog';
import { ScriptedCommandRunner, type ScriptedOutcome } from '../testing/doubles/ScriptedCommandRunner';

const CREDENTIALS: AwsProcessCredentials = { Version: 1, AccessKeyId: 'AKIA', SecretAccessKey: 'secret' };
const OK = { exitCode: 0, stdout: '', stderr: '' };
const expired = (): AwsCredentialError => new AwsCredentialError('sso-expired', 'The AWS SSO session of profile "p" has expired.');

/** A source answering from a queue of credentials or errors. */
function scriptedSource(outcomes: (AwsProcessCredentials | Error)[]): CredentialSource & { calls: number } {
	const source = {
		calls: 0,
		export() {
			source.calls += 1;
			const next = outcomes.shift();
			if (next === undefined) return Promise.reject(new Error('the scripted source has no outcome left'));
			return next instanceof Error ? Promise.reject(next) : Promise.resolve(next);
		},
	};
	return source;
}

function build(inner: CredentialSource, renewer: ScriptedOutcome[], now: () => number = () => 0) {
	const runner = new ScriptedCommandRunner(renewer);
	const log = new RecordingSandboxLog();
	const source = new RenewingCredentialSource({
		inner,
		commandRunner: runner,
		argv: ['/opt/auto-aws-sso', '--profile', '{profile}', '--if-expired'],
		log,
		now,
		logHint: '/tmp/wrapper.log',
	});
	return { source, runner, log };
}

describe('RenewingCredentialSource', () => {
	it('does not run the renewer while the session is valid', async () => {
		const { source, runner } = build(scriptedSource([CREDENTIALS]), []);
		expect(await source.export('p')).toBe(CREDENTIALS);
		expect(runner.requests).toEqual([]);
	});

	it('runs the renewer once (no shell, profile substituted) and retries the export once', async () => {
		const inner = scriptedSource([expired(), CREDENTIALS]);
		const { source, runner, log } = build(inner, [OK]);

		expect(await source.export('p')).toBe(CREDENTIALS);

		expect(runner.requests).toHaveLength(1);
		expect(runner.requests[0]).toMatchObject({ command: '/opt/auto-aws-sso', args: ['--profile', 'p', '--if-expired'] });
		expect(inner.calls).toBe(2);
		expect(log.text()).toContain('running the configured renewer');
	});

	it('renew() runs the renewer on its own (the on-demand route): undefined when renewed, the cause when not, and exposes the log hint', async () => {
		const { source, runner } = build(scriptedSource([]), [OK, { exitCode: 2, stdout: '', stderr: 'denied' }]);

		expect(await source.renew('p')).toBeUndefined();
		expect(await source.renew('q')).toBe('"/opt/auto-aws-sso" failed (exit code 2: denied)');
		expect(runner.requests.map(request => request.args)).toEqual([
			['--profile', 'p', '--if-expired'],
			['--profile', 'q', '--if-expired'],
		]);
		expect(source.logHint).toBe('/tmp/wrapper.log');
	});

	it('reports an expiry right after a successful renewal as is, without renewing again', async () => {
		const inner = scriptedSource([expired(), expired()]);
		const { source, runner } = build(inner, [OK]);

		await expect(source.export('p')).rejects.toMatchObject({ code: 'sso-expired' });
		expect(runner.requests).toHaveLength(1);
		expect(inner.calls).toBe(2);
	});

	it('says why the renewer failed and where to look; no export retry', async () => {
		const inner = scriptedSource([expired()]);
		const { source } = build(inner, [{ exitCode: 3, stdout: '', stderr: 'no refresh token\nmore' }]);

		const error = (await source.export('p').then(
			() => undefined,
			(rejected: unknown) => rejected
		)) as AwsCredentialError;

		expect(error).toBeInstanceOf(AwsCredentialError);
		expect(error.code).toBe('sso-expired');
		expect(error.message).toContain('did not renew it: "/opt/auto-aws-sso" failed (exit code 3: no refresh token)');
		expect(error.message).toContain('/tmp/wrapper.log');
		expect(inner.calls).toBe(1);
	});

	it('does not start the renewer again right after a failure, then does once the delay has passed', async () => {
		let clock = 0;
		const inner = scriptedSource([expired(), expired(), expired(), CREDENTIALS]);
		const { source, runner } = build(inner, [{ exitCode: 1, stdout: '', stderr: 'nope' }, OK], () => clock);

		await expect(source.export('p')).rejects.toThrow(/did not renew it/);
		clock = 10_000;
		await expect(source.export('p')).rejects.toThrow(/not retried before 60 s/);
		expect(runner.requests).toHaveLength(1);

		clock = 61_000;
		expect(await source.export('p')).toBe(CREDENTIALS);
		expect(runner.requests).toHaveLength(2);
	});

	it('shares one renewer run between concurrent requests for the same profile', async () => {
		let release: (() => void) | undefined;
		const gate = new Promise<void>(resolve => (release = resolve));
		const inner = scriptedSource([expired(), expired(), CREDENTIALS, CREDENTIALS]);
		const { source, runner } = build(inner, [
			async () => {
				await gate;
				return OK;
			},
		]);

		const first = source.export('p');
		const second = source.export('p');
		await new Promise(resolve => setTimeout(resolve, 10));
		release?.();

		expect(await Promise.all([first, second])).toEqual([CREDENTIALS, CREDENTIALS]);
		expect(runner.requests).toHaveLength(1);
	});

	it('passes any other error through untouched', async () => {
		const failure = new AwsCredentialError('profile-not-found', 'no such profile');
		const { source, runner } = build(scriptedSource([failure]), []);
		await expect(source.export('p')).rejects.toBe(failure);
		expect(runner.requests).toEqual([]);
	});

	it('reports a renewer that cannot start', async () => {
		const { source } = build(scriptedSource([expired()]), [new Error('spawn /opt/auto-aws-sso ENOENT')]);
		await expect(source.export('p')).rejects.toThrow(/failed \(.*ENOENT/);
	});

	it('refuses an empty renewer command', () => {
		expect(
			() =>
				new RenewingCredentialSource({
					inner: scriptedSource([]),
					commandRunner: new ScriptedCommandRunner(),
					argv: [],
					log: new RecordingSandboxLog(),
				})
		).toThrow(/executable/);
	});
});
