import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC_ROOT = path.resolve(__dirname, '..');
const PLUGIN_ROOT = __dirname;

function sourceFiles(directory: string): string[] {
	return fs.readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
		const full = path.join(directory, entry.name);
		if (entry.isDirectory()) {
			return entry.name === 'node_modules' ? [] : sourceFiles(full);
		}
		return /\.(ts|cjs|mjs|js)$/.test(entry.name) ? [full] : [];
	});
}

/** LAYER-3: only the distribute plugin reads the context of `machine distribute`; flow core and the generic commands know nothing of machine. */
describe('MACHINE_LOG_ is read only by the distribute plugin', () => {
	it('no source file outside src/distribute mentions MACHINE_LOG_', () => {
		const offenders = sourceFiles(SRC_ROOT)
			.filter(file => !file.startsWith(PLUGIN_ROOT + path.sep))
			.filter(file => fs.readFileSync(file, 'utf8').includes('MACHINE_LOG_'))
			.map(file => path.relative(SRC_ROOT, file));
		expect(offenders, 'read MACHINE_LOG_* only in src/distribute (DistributeLogContextReader); pass plain flags to the generic commands').toEqual([]);
	});
});
