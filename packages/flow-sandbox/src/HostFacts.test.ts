import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';

import { NodeHostFacts, SKIP_HOST_CHECKS_VARIABLE, hostFactsFor } from './HostFacts';

function errno(code: string): NodeJS.ErrnoException {
	return Object.assign(new Error(code), { code });
}

describe('NodeHostFacts.deviceAccess', () => {
	it('is ok for a path that can be read and written', () => {
		const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'host-facts-'));
		try {
			const file = path.join(directory, 'device');
			fs.writeFileSync(file, '');
			expect(new NodeHostFacts().deviceAccess(file)).toBe('ok');
		} finally {
			fs.rmSync(directory, { recursive: true, force: true });
		}
	});

	it('is missing for a path that does not exist', () => {
		expect(new NodeHostFacts().deviceAccess(path.join(os.tmpdir(), 'host-facts-absent', 'device'))).toBe('missing');
	});

	it.each(['EACCES', 'EPERM'])('is no-access when the system answers %s', code => {
		const facts = new NodeHostFacts(() => {
			throw errno(code);
		});
		expect(facts.deviceAccess('/dev/kvm')).toBe('no-access');
	});

	it.each(['ENOTDIR', 'EIO', 'ELOOP', 'EMFILE'])(
		'answers unreadable with the code and the text of the error %s instead of throwing',
		code => {
			const facts = new NodeHostFacts(() => {
				throw Object.assign(new Error(`${code}: odd failure`), { code });
			});
			expect(facts.deviceAccess('/dev/kvm')).toEqual({
				state: 'unreadable',
				code,
				message: `${code}: odd failure`,
			});
		}
	);

	it('answers unreadable with code "unknown" for a thrown value that has no code', () => {
		const facts = new NodeHostFacts(() => {
			throw 'boom';
		});
		expect(facts.deviceAccess('/dev/kvm')).toEqual({ state: 'unreadable', code: 'unknown', message: 'boom' });
	});
});

describe('hostFactsFor', () => {
	function collect(): { warnings: string[]; warn: (message: string) => void } {
		const warnings: string[] = [];
		return { warnings, warn: message => warnings.push(message) };
	}

	it('is the real host for a real sbx, with no warning', () => {
		const { warnings, warn } = collect();
		expect(hostFactsFor({}, warn)).toBeInstanceOf(NodeHostFacts);
		expect(warnings).toEqual([]);
	});

	it('is nothing when SBX_MOCK_PATH replaces sbx: a mock runs no virtual machine, so /dev/kvm is irrelevant', () => {
		const { warnings, warn } = collect();
		expect(hostFactsFor({ SBX_MOCK_PATH: '/tmp/mock-sbx.mjs' }, warn)).toBeUndefined();
		expect(warnings).toEqual([]);
	});

	it('treats an empty SBX_MOCK_PATH as not set, like SbxBinaryLocator', () => {
		expect(hostFactsFor({ SBX_MOCK_PATH: '' }, collect().warn)).toBeInstanceOf(NodeHostFacts);
	});

	it('is nothing, with ONE loud warning, when only the skip variable is 1', () => {
		const { warnings, warn } = collect();
		expect(hostFactsFor({ [SKIP_HOST_CHECKS_VARIABLE]: '1' }, warn)).toBeUndefined();
		expect(warnings).toHaveLength(1);
		expect(warnings[0]).toContain('WARNING');
		expect(warnings[0]).toContain(SKIP_HOST_CHECKS_VARIABLE);
		expect(warnings[0]).toContain('/dev/kvm');
		expect(warnings[0]).toContain('NOT checked');
		expect(warnings[0]).toContain('tests only');
		expect(warnings[0]).toContain('unset it in production');
	});

	it('is nothing, with the warning, when both the mock and the skip variable are set', () => {
		const { warnings, warn } = collect();
		expect(
			hostFactsFor({ SBX_MOCK_PATH: '/tmp/mock-sbx.mjs', [SKIP_HOST_CHECKS_VARIABLE]: '1' }, warn)
		).toBeUndefined();
		expect(warnings).toHaveLength(1);
	});

	it('treats an empty skip variable as not set', () => {
		const { warnings, warn } = collect();
		expect(hostFactsFor({ [SKIP_HOST_CHECKS_VARIABLE]: '' }, warn)).toBeInstanceOf(NodeHostFacts);
		expect(warnings).toEqual([]);
	});

	it.each(['0', 'true', 'yes', '11', ' 1', '1 '])(
		'throws an actionable error for the value "%s": only 1 is accepted, nothing is guessed',
		value => {
			const { warnings, warn } = collect();
			expect(() => hostFactsFor({ [SKIP_HOST_CHECKS_VARIABLE]: value }, warn)).toThrow(
				new RegExp(`${SKIP_HOST_CHECKS_VARIABLE}.*"${value}".*exactly 1.*unset`, 's')
			);
			expect(warnings).toEqual([]);
		}
	);

	it('throws for a bad skip value even when SBX_MOCK_PATH is set', () => {
		expect(() =>
			hostFactsFor({ SBX_MOCK_PATH: '/tmp/mock-sbx.mjs', [SKIP_HOST_CHECKS_VARIABLE]: 'true' }, collect().warn)
		).toThrow(SKIP_HOST_CHECKS_VARIABLE);
	});
});
