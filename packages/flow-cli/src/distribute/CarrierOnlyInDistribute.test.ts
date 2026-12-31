import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC_ROOT = path.resolve(__dirname, '..');

function sourceFiles(directory: string): string[] {
	return fs.readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
		const full = path.join(directory, entry.name);
		if (entry.isDirectory()) {
			return entry.name === 'node_modules' ? [] : sourceFiles(full);
		}
		return /\.(ts|cjs|mjs|js)$/.test(entry.name) && !/\.test\.ts$/.test(entry.name) ? [full] : [];
	});
}

function filesOutside(): string[] {
	return sourceFiles(SRC_ROOT).filter(file => !file.startsWith(__dirname + path.sep));
}

function offenders(pattern: RegExp): string[] {
	return filesOutside()
		.filter(file => pattern.test(fs.readFileSync(file, 'utf8')))
		.map(file => path.relative(SRC_ROOT, file));
}

/** Comments and string literals, in source order: a quote inside a comment or inside another string starts nothing. */
const COMMENT_OR_STRING = /\/\*[\s\S]*?\*\/|\/\/[^\n]*|(['"`])((?:\\[\s\S]|(?!\1)[^\\])*)\1/g;

/** A string literal that is exactly the program name; comments and sentences that mention it do not count. */
function namesProgram(file: string): boolean {
	const literals = fs.readFileSync(file, 'utf8').matchAll(COMMENT_OR_STRING);
	return [...literals].some(match => /^machine(\.cmd|\.exe)?$/.test(match[2] ?? ''));
}

describe('the carrier program is reached only from src/distribute', () => {
	it('no source file outside src/distribute imports the adapter', () => {
		expect(offenders(/from\s+'[^']*CarrierCli(\.js)?'|import\(\s*'[^']*CarrierCli/), 'depend on the request-transport contract instead').toEqual([]);
	});

	it('no source file outside src/distribute names the program as a string, so none can spawn it', () => {
		expect(namesProgram(path.join(__dirname, 'CarrierCli.ts')), 'the scan must see the literal in the adapter').toBe(true);
		expect(filesOutside().filter(namesProgram),'start the program only through src/distribute/CarrierCli').toEqual([]);
	});
});
