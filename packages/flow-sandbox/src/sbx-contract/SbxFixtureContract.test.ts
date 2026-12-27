import * as fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import { SUPPORTED_SBX_VERSIONS } from '../sbx/PinnedSbxVersion';
import { SandboxError } from '../common/SandboxError';
import { SbxCliRuntime } from '../sbx/SbxCliRuntime';
import { SbxOutputParser } from '../sbx/SbxOutputParser';
import { SbxStartNoticeFilter } from '../sbx/SbxStartNoticeFilter';
import { SbxFixtures } from '../testing/sbx-support/SbxFixtures';

// Every sbx output the package interprets, checked on the captured fixtures of EVERY validated version, so that adding a version
// to SUPPORTED_SBX_VERSIONS without its fixtures (or with outputs the parsers cannot read) fails here and not in production.
// Outputs with no fixture at all are listed in README ("Parsed sbx outputs").
const REPLAY = fileURLToPath(new URL('../testing/sbx-support/sbx-replay.mjs', import.meta.url));
const MISSING = 'fs-capture-missing';

const parser = new SbxOutputParser();

describe.each(SUPPORTED_SBX_VERSIONS)('sbx %s fixtures', version => {
	const fixtures = new SbxFixtures(version);

	it('are captured for this version and carry every output the parsers read', () => {
		expect(fixtures.manifest().sbxVersion).toBe(version);
		for (const id of [
			'version',
			'ls-json',
			'diagnose-json',
			'policy-ls-json',
			'settings-ls-json',
			'exec-after-stop',
			'err-exec-missing',
			'err-stop-missing',
			'err-rm-missing',
			'err-cp-missing',
		]) {
			expect(() => fixtures.command(id), `${id} missing for sbx ${version}`).not.toThrow();
		}
	});

	it('are read by every parser (version, ls --json, diagnose --json, policy ls --json, settings ls --json)', () => {
		expect(parser.parseVersion(fixtures.stdout('version')).version).toBe(version);
		const raw = fixtures.json('ls-json') as { name: string }[];
		expect(parser.parseList(fixtures.stdout('ls-json')).map(entry => entry.name)).toEqual(
			raw.map(entry => entry.name)
		);
		expect(parser.parseDiagnose(fixtures.stdout('diagnose-json')).checks.length).toBeGreaterThan(0);
		expect(parser.parseNetworkPolicy(fixtures.stdout('policy-ls-json')).allowedResourceCount).toBeGreaterThan(0);
		expect(parser.parseSettings(fixtures.stdout('settings-ls-json')).size).toBeGreaterThan(0);
	});

	it('hold the "sandbox not found" error text the runtime matches, on stderr, for exec, stop, rm and cp', () => {
		for (const id of ['err-exec-missing', 'err-stop-missing', 'err-rm-missing', 'err-cp-missing']) {
			expect(fixtures.stdout(id), id).toBe('');
			expect(fixtures.stderr(id).startsWith(`error: sandbox '${MISSING}' not found`), id).toBe(true);
		}
		expect(fixtures.command('err-exec-missing').exitCode).toBe(125);
		for (const id of ['err-stop-missing', 'err-rm-missing', 'err-cp-missing']) {
			expect(fixtures.command(id).exitCode, id).toBe(1);
		}
	});

	it('hold the start notice of `exec` on a stopped sandbox, which the runtime strips', () => {
		const stderr = fixtures.stderr('exec-after-stop').replaceAll('<sandbox>', 'box-1');
		expect(stderr.startsWith(SbxStartNoticeFilter.noticeFor('box-1'))).toBe(true);
		expect(SbxStartNoticeFilter.strip('box-1', stderr)).toBe('');
	});

	it('make SbxCliRuntime report a missing sandbox as not-found for exec, stop, remove, copyIn and copyOut', async () => {
		const runtime = new SbxCliRuntime({
			binaryPath: REPLAY,
			env: { ...process.env, SBX_REPLAY_VERSION: version },
		});
		const kinds: Record<string, string | undefined> = {};
		const attempts: Record<string, () => Promise<unknown>> = {
			exec: () => runtime.exec({ sandbox: MISSING, command: ['true'] }),
			stop: () => runtime.stop(MISSING),
			remove: () => runtime.remove(MISSING),
			copyIn: () => runtime.copyIn({ sandbox: MISSING, hostPath: REPLAY, sandboxPath: '/x' }),
			copyOut: () => runtime.copyOut({ sandbox: MISSING, hostPath: process.cwd(), sandboxPath: '/x' }),
		};
		for (const [name, attempt] of Object.entries(attempts)) {
			kinds[name] = await attempt().then(
				() => 'resolved',
				(error: unknown) => (error instanceof SandboxError ? error.kind : String(error))
			);
		}
		expect(kinds).toEqual({
			exec: 'not-found',
			stop: 'not-found',
			remove: 'not-found',
			copyIn: 'not-found',
			copyOut: 'not-found',
		});
	});

	it('make SbxCliRuntime drop the start notice from the stderr of `exec` on a stopped sandbox', async () => {
		const runtime = new SbxCliRuntime({
			binaryPath: REPLAY,
			env: { ...process.env, SBX_REPLAY_VERSION: version },
		});
		const streamed: string[] = [];
		const result = await runtime.exec({
			sandbox: 'box-1',
			command: ['true'],
			onStderr: text => streamed.push(text),
		});
		expect(result).toEqual({ exitCode: 0, stdout: '', stderr: '' });
		expect(streamed.join('')).toBe('');
	});

	it('are accepted by the version check of the runtime (readVersion)', async () => {
		const runtime = new SbxCliRuntime({
			binaryPath: REPLAY,
			env: { ...process.env, SBX_REPLAY_VERSION: version },
		});
		expect((await runtime.readVersion()).version).toBe(version);
		expect(fs.existsSync(fixtures.directory)).toBe(true);
	});
});
