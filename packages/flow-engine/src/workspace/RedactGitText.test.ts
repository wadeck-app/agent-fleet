import { describe, expect, it } from 'vitest';

import { redactGitText, redactSecrets } from './RedactGitText';

describe('redactGitText', () => {
	it.each([
		["fatal: unable to access 'https://user:s3cret@github.com/o/r.git/': 403", 's3cret'],
		[
			'fatal: could not read from https://ghp_abcdefghijklmnopqrstuvwxyz0123456789@github.com/o/r',
			'ghp_abcdefghijklmnopqrstuvwxyz0123456789',
		],
		['remote: token ghp_abcdefghijklmnopqrstuvwxyz0123456789 rejected', 'ghp_abcdefghijklmnopqrstuvwxyz0123456789'],
		[
			'using github_pat_11ABCDEFG0123456789_abcdefghijklmnopqrstuvwxyz',
			'github_pat_11ABCDEFG0123456789_abcdefghijklmnopqrstuvwxyz',
		],
		['http.extraheader: Authorization: Basic dXNlcjpwYXNzd29yZA==', 'dXNlcjpwYXNzd29yZA=='],
		['Authorization: Bearer abc.def.ghi-123456', 'abc.def.ghi-123456'],
		['password=hunter22 failed', 'hunter22'],
		['ssh://me:p@ss@host.example/repo.git', 'p@ss'],
	])('removes the secret from %j', (input, secret) => {
		const out = redactGitText(input);
		expect(out).not.toContain(secret);
		expect(out).toContain('***');
	});

	it('keeps host, path and the text git wrote around the secret', () => {
		expect(redactGitText("fatal: unable to access 'https://user:pw@github.com/o/r.git/': 403")).toBe(
			"fatal: unable to access 'https://***@github.com/o/r.git/': 403"
		);
	});

	it('keeps commit hashes, which are not secrets', () => {
		const sha = 'a'.repeat(40);
		expect(redactGitText(`HEAD is now at ${sha} init`)).toContain(sha);
	});

	// A long path is not a secret: it must stay readable, the user has to know which folder is the problem (FLOW-89).
	it.each([redactGitText, redactSecrets])('keeps a workspace path of more than 40 characters', redact => {
		const dir = '/var/folders/02/lbrpvg8d7g74zvt627kb7gxc0000gn/T/run-waiting-fBwtbw/pool/ws-1';
		expect(dir.length).toBeGreaterThan(40);
		expect(redact(`Failed to allocate the workspace: ${dir} is gone`)).toContain(dir);
	});

	it('caps the number of lines and their length and says how many were dropped', () => {
		const lines = Array.from({ length: 9 }, (_, i) => `line ${String(i)} ${'x '.repeat(400)}`).join('\n');
		const out = redactGitText(lines);
		expect(out.split('\n')).toHaveLength(6);
		expect(out).toContain('(4 more lines omitted)');
		expect(out.split('\n')[0]!.length).toBeLessThanOrEqual(301);
	});

	it('drops blank lines', () => {
		expect(redactGitText('\n\nfatal: x\n\n')).toBe('fatal: x');
	});
});

describe('redactSecrets', () => {
	// The refusal message is written by flow itself and carries its advice after a long path: it must arrive whole.
	it('masks secrets but never cuts a long line or drops lines', () => {
		const long = `${'x '.repeat(300)}end`;
		const text = `first https://user:s3cret@github.com/o/r\n${long}\nthird\nfourth\nfifth\nsixth\nseventh`;
		const out = redactSecrets(text);
		expect(out).not.toContain('s3cret');
		expect(out).toContain(long);
		expect(out.split('\n')).toHaveLength(7);
	});
});
