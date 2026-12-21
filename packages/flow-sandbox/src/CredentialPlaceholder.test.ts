import { describe, expect, it } from 'vitest';

import { CredentialPlaceholder } from './CredentialPlaceholder';

describe('CredentialPlaceholder', () => {
	it('generates kkph plus 32 alphanumeric characters, different each time', () => {
		const a = CredentialPlaceholder.generate();
		const b = CredentialPlaceholder.generate();

		expect(a).toMatch(/^kkph[0-9a-zA-Z]{32}$/);
		expect(a).not.toBe(b);
	});

	// sbx 0.55.0 does not substitute a placeholder made only of lowercase letters and digits (FLOW-65, measured on the box; the FLOW-63 finding about 32 hex was a contaminated test).
	it('always has an upper-case letter, a lower-case letter and a digit in the tail', () => {
		for (let index = 0; index < 500; index++) {
			const tail = CredentialPlaceholder.generate().slice(CredentialPlaceholder.PREFIX.length);
			expect(tail).toMatch(/[A-Z]/);
			expect(tail).toMatch(/[a-z]/);
			expect(tail).toMatch(/[0-9]/);
		}
	});

	it('matches the endpoint bearer pattern (no hyphen)', () => {
		expect(`Bearer ${CredentialPlaceholder.generate()}`).toMatch(/^Bearer ([A-Za-z0-9._~+/=-]{16,512})$/);
	});

	it('recognises the current, the previous (fwph) and the legacy (flow-ph-) shapes', () => {
		expect(CredentialPlaceholder.isPlaceholder(CredentialPlaceholder.generate())).toBe(true);
		expect(CredentialPlaceholder.isPlaceholder(`kkph${'a'.repeat(32)}`)).toBe(true);
		expect(CredentialPlaceholder.isPlaceholder(`kkph${'aB3'.repeat(10)}ab`)).toBe(true);
		expect(CredentialPlaceholder.isPlaceholder(`fwph${'a'.repeat(32)}`)).toBe(true);
		expect(CredentialPlaceholder.isPlaceholder(`flow-ph-${'a'.repeat(32)}`)).toBe(true);
	});

	it('rejects real secrets and malformed values', () => {
		expect(CredentialPlaceholder.isPlaceholder('f'.repeat(64))).toBe(false);
		expect(CredentialPlaceholder.isPlaceholder(`kkph${'a'.repeat(31)}`)).toBe(false);
		expect(CredentialPlaceholder.isPlaceholder('')).toBe(false);
	});
});
