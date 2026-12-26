import { describe, expect, it } from 'vitest';

import { DistributeMain } from './DistributeMain.js';

function make(env: NodeJS.ProcessEnv = {}, exists = true) {
	const out: string[] = [];
	const err: string[] = [];
	const main = new DistributeMain({
		env,
		readStdin: () => '{"version":"1","flows":[]}',
		apply: async () => ({ exitCode: 0, message: 'applied' }),
		nodePath: '/n/node',
		binPath: '/b/flow.js',
		exists: () => exists,
		stdout: text => out.push(text),
		stderr: text => err.push(text),
	});
	return { main, out: () => out.join(''), err: () => err.join('') };
}

describe('DistributeMain', () => {
	it('prints the help without arguments', async () => {
		const { main, out } = make();
		expect(await main.run([])).toBe(0);
		expect(out()).toMatch(/flow distribute aliases/);
	});

	it('aliases prints the alias text', async () => {
		const { main, out } = make();
		expect(await main.run(['aliases'])).toBe(0);
		expect(out()).toBe('/n/node /b/flow.js distribute apply\n');
	});

	it('aliases --node/--bin override, --json is JSON, a missing bin exits 1', async () => {
		const { main, out } = make();
		expect(await main.run(['aliases', '--json', '--node', '/x/node', '--bin', '/x/flow.js'])).toBe(0);
		expect(JSON.parse(out()).text).toBe('/x/node /x/flow.js distribute apply');
		const missing = make({}, false);
		expect(await missing.main.run(['aliases'])).toBe(1);
		expect(missing.err()).toMatch(/\[fail\]/);
	});

	it('allow-set prints the manifest as JSON', async () => {
		const { main, out } = make();
		expect(await main.run(['allow-set'])).toBe(0);
		expect(JSON.parse(out()).entries).toHaveLength(2);
	});

	it('check compares the signed text', async () => {
		const { main, err } = make();
		expect(await main.run(['check', '--signed', '/old distribute apply'])).toBe(1);
		expect(err()).toMatch(/sign the new text/);
		expect(await make().main.run(['check'])).toBe(0);
	});

	it.each([
		['an unknown subcommand', ['frobnicate']],
		['an unexpected argument', ['aliases', '--nope']],
		['a flag without value', ['aliases', '--node']],
		['a flag twice', ['aliases', '--node', 'a', '--node', 'b']],
		['--json on allow-set', ['allow-set', '--json']],
	])('exits 1 on %s', async (_name, words) => {
		const { main, err } = make();
		expect(await main.run(words)).toBe(1);
		expect(err()).toMatch(/\[fail\]/);
	});

	it('apply writes [ok] on stderr with exit 0, and ignores the shim flag', async () => {
		const { main, err } = make({ MACHINE_LOG_PROPOSAL_ID: 'p', MACHINE_LOG_AT: '1766656800', MACHINE_LOG_PROPOSER: 'mac' });
		expect(await main.run(['--cli-foreground', 'apply', 'register', '--machine', 'mac', '--schema', '1', '--stdin'])).toBe(0);
		expect(err()).toBe('[ok] applied\n');
	});

	it('apply writes [fail] and exit 10 on a refusal', async () => {
		const { main, err } = make({});
		expect(await main.run(['apply', 'register', '--machine', 'mac', '--schema', '1', '--stdin'])).toBe(10);
		expect(err()).toMatch(/^\[fail\] /);
	});
});
