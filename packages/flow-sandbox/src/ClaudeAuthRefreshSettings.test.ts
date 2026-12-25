import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ClaudeAuthRefreshSettings } from './ClaudeAuthRefreshSettings';
import { SandboxError } from './SandboxError';
import { failure } from './testing/ExpectedFailures';

const COMMAND = '/home/agent/.flow-credentials/renew-auth.sh claude';
let directory: string;
let file: string;

beforeEach(() => {
	directory = fs.mkdtempSync(path.join(os.tmpdir(), 'flow-sandbox-settings-'));
	file = path.join(directory, 'settings.json');
});

afterEach(() => fs.rmSync(directory, { recursive: true, force: true }));

describe('ClaudeAuthRefreshSettings.apply', () => {
	it('creates settings.json with awsAuthRefresh', () => {
		expect(ClaudeAuthRefreshSettings.apply(directory, COMMAND)).toBe('created');

		expect(JSON.parse(fs.readFileSync(file, 'utf8'))).toEqual({ awsAuthRefresh: COMMAND });
	});

	it('merges into an existing file and keeps every other key', () => {
		fs.writeFileSync(file, JSON.stringify({ theme: 'dark', permissions: { allow: ['Bash(ls)'] } }));

		expect(ClaudeAuthRefreshSettings.apply(directory, COMMAND)).toBe('merged');

		expect(JSON.parse(fs.readFileSync(file, 'utf8'))).toEqual({
			theme: 'dark',
			permissions: { allow: ['Bash(ls)'] },
			awsAuthRefresh: COMMAND,
		});
	});

	it('leaves the file untouched when awsAuthRefresh already has this value (idempotent)', () => {
		const text = `{"awsAuthRefresh":"${COMMAND}","x":1}`;
		fs.writeFileSync(file, text);

		expect(ClaudeAuthRefreshSettings.apply(directory, COMMAND)).toBe('unchanged');

		expect(fs.readFileSync(file, 'utf8')).toBe(text);
	});

	it('keeps an awsAuthRefresh that has another value and says so', () => {
		const text = '{"awsAuthRefresh":"my-own-login"}';
		fs.writeFileSync(file, text);

		expect(ClaudeAuthRefreshSettings.apply(directory, COMMAND)).toBe('kept-existing');

		expect(fs.readFileSync(file, 'utf8')).toBe(text);
	});

	it('refuses to overwrite a file that is not JSON or not an object, naming the path', () => {
		for (const content of ['{not json', '[1,2]', 'null', '"text"']) {
			fs.writeFileSync(file, content);

			const error = failure(() => ClaudeAuthRefreshSettings.apply(directory, COMMAND), content);

			expect(error).toBeInstanceOf(SandboxError);
			expect(error.message, content).toContain(file);
			expect(fs.readFileSync(file, 'utf8'), content).toBe(content);
		}
	});
});
