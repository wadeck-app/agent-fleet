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
		return /\.(ts|cjs|mjs|js)$/.test(entry.name) ? [full] : [];
	});
}

/** `orch show <job>` starts an orchestrator daemon under the current HOME when none runs: tests leaked orphans. flow never runs `orch`. */
describe('flow never runs the orch command', () => {
	it('no source file spawns a command named orch', () => {
		const spawning = /(?:execFile|execFileSync|spawn|spawnSync|exec|execSync|runCommand)\s*\(\s*['"`]orch['"`]|runOrch|['"`]orch['"`]\s*,\s*\[/;
		const offenders = sourceFiles(SRC_ROOT)
			.filter(file => file !== __filename)
			.filter(file => spawning.test(fs.readFileSync(file, 'utf8')))
			.map(file => path.relative(SRC_ROOT, file));
		expect(offenders, 'flow must not spawn `orch`: use the flow-owned launchd agent (MacLaunchAgent)').toEqual([]);
	});
});
