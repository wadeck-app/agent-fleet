import { describe, expect, it } from 'vitest';

import { DistributeAlias } from './DistributeAlias.js';

const yes = (): boolean => true;

describe('DistributeAlias', () => {
	it('the global bin is bin/flow.js next to the bundle', () => {
		expect(DistributeAlias.globalBinOf('/g/node_modules/@wadeck-app/flow-cli/flow.cjs').replace(/\\/g, '/')).toBe('/g/node_modules/@wadeck-app/flow-cli/bin/flow.js');
	});

	it('the text is node, bin and "distribute apply", with forward slashes', () => {
		const alias = DistributeAlias.describe({ nodePath: 'C:\\App\\nodejs\\node.exe', binPath: 'C:\\App\\nodejs\\node_modules\\@wadeck-app\\flow-cli\\bin\\flow.js', exists: yes });
		expect(alias.text).toBe('C:/App/nodejs/node.exe C:/App/nodejs/node_modules/@wadeck-app/flow-cli/bin/flow.js distribute apply');
		expect(alias.problems).toEqual([]);
	});

	it('reports a character a typed alias cannot hold', () => {
		const alias = DistributeAlias.describe({ nodePath: 'C:/Program Files/nodejs/node.exe', binPath: '/b/flow.js', exists: yes });
		expect(alias.problems.join('\n')).toMatch(/Program Files.*Fix:/s);
	});

	it('reports a missing bin', () => {
		const alias = DistributeAlias.describe({ nodePath: '/n/node', binPath: '/b/flow.js', exists: () => false });
		expect(alias.problems.join('\n')).toMatch(/does not exist.*Fix:/s);
	});

	it('reports a text over 512 characters', () => {
		const alias = DistributeAlias.describe({ nodePath: '/n/node', binPath: `/${'a'.repeat(520)}/flow.js`, exists: yes });
		expect(alias.problems.join('\n')).toMatch(/over the 512/);
	});

	it('warns about a versioned path', () => {
		const alias = DistributeAlias.describe({ nodePath: '/n/v22.1.0/node', binPath: '/b/flow.js', exists: yes });
		expect(alias.warnings.join('\n')).toMatch(/version number/);
		expect(alias.problems).toEqual([]);
	});

	it('check: a different signed text is a problem, the same one is not', () => {
		const input = { nodePath: '/n/node', binPath: '/b/flow.js', exists: yes };
		expect(DistributeAlias.check({ ...input, signed: '/n/node /b/flow.js distribute apply\n' })).toMatchObject({ signedMatches: true, problems: [] });
		const stale = DistributeAlias.check({ ...input, signed: '/old/node /b/flow.js distribute apply' });
		expect(stale.signedMatches).toBe(false);
		expect(stale.problems.join('\n')).toMatch(/sign the new text/);
		expect(DistributeAlias.check(input).signedMatches).toBeUndefined();
	});
});
