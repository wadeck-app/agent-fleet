import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { EntryPoint } from './EntryPoint';

describe('EntryPoint.isInvoked', () => {
	let root: string;
	let script: string;

	beforeEach(() => {
		root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'entry-point-')));
		fs.mkdirSync(path.join(root, 'real'));
		script = path.join(root, 'real', 'bundle.cjs');
		fs.writeFileSync(script, '');
		// A junction needs no privilege on Windows; the type is ignored elsewhere.
		fs.symlinkSync(path.join(root, 'real'), path.join(root, 'link'), 'junction');
	});

	afterEach(() => {
		fs.rmSync(root, { recursive: true, force: true });
	});

	it('is true when the script is reached through a symlinked directory', () => {
		expect(EntryPoint.isInvoked(path.join(root, 'link', 'bundle.cjs'), script)).toBe(true);
	});

	it('is false for another script, a missing path, or no script', () => {
		const other = path.join(root, 'real', 'other.cjs');
		fs.writeFileSync(other, '');
		expect(EntryPoint.isInvoked(other, script)).toBe(false);
		expect(EntryPoint.isInvoked(path.join(root, 'missing'), script)).toBe(false);
		expect(EntryPoint.isInvoked(undefined, script)).toBe(false);
	});
});
