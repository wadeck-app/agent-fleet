import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';

import { NodeHostFacts, hostFactsFor } from './HostFacts';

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

	it('rethrows an unexpected error instead of guessing', () => {
		const facts = new NodeHostFacts(() => {
			throw errno('EIO');
		});
		expect(() => facts.deviceAccess('/dev/kvm')).toThrow('EIO');
	});
});

describe('hostFactsFor', () => {
	it('is the real host for a real sbx', () => {
		expect(hostFactsFor({})).toBeInstanceOf(NodeHostFacts);
	});

	it('is nothing when SBX_MOCK_PATH replaces sbx: a mock runs no virtual machine, so /dev/kvm is irrelevant', () => {
		expect(hostFactsFor({ SBX_MOCK_PATH: '/tmp/mock-sbx.mjs' })).toBeUndefined();
	});

	it('treats an empty SBX_MOCK_PATH as not set, like SbxBinaryLocator', () => {
		expect(hostFactsFor({ SBX_MOCK_PATH: '' })).toBeInstanceOf(NodeHostFacts);
	});
});
