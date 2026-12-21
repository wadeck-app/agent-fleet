import { describe, expect, it } from 'vitest';

import { CredentialPlaceholder } from './CredentialPlaceholder';

describe('CredentialPlaceholder', () => {
	it('generates kkph plus 32 base36 characters, different each time', () => {
		const a = CredentialPlaceholder.generate();
		const b = CredentialPlaceholder.generate();

		expect(a).toMatch(/^kkph[0-9a-z]{32}$/);
		expect(a).not.toBe(b);
	});

	// sbx 0.55.0 does not substitute a placeholder whose tail is exactly 32 lowercase hex characters (FLOW-63, measured on the box).
	it('never ends with exactly 32 lowercase hex characters', () => {
		for (let index = 0; index < 500; index++) {
			expect(CredentialPlaceholder.generate()).not.toMatch(/^kkph[0-9a-f]{32}$/);
		}
	});

	it('matches the endpoint bearer pattern (no hyphen)', () => {
		expect(`Bearer ${CredentialPlaceholder.generate()}`).toMatch(/^Bearer ([A-Za-z0-9._~+/=-]{16,512})$/);
	});

	it('recognises the current, the previous (fwph) and the legacy (flow-ph-) shapes', () => {
		expect(CredentialPlaceholder.isPlaceholder(CredentialPlaceholder.generate())).toBe(true);
		expect(CredentialPlaceholder.isPlaceholder(`kkph${'a'.repeat(32)}`)).toBe(true);
		expect(CredentialPlaceholder.isPlaceholder(`fwph${'a'.repeat(32)}`)).toBe(true);
		expect(CredentialPlaceholder.isPlaceholder(`flow-ph-${'a'.repeat(32)}`)).toBe(true);
	});

	it('rejects real secrets and malformed values', () => {
		expect(CredentialPlaceholder.isPlaceholder('f'.repeat(64))).toBe(false);
		expect(CredentialPlaceholder.isPlaceholder(`kkph${'a'.repeat(31)}`)).toBe(false);
		expect(CredentialPlaceholder.isPlaceholder(`kkph${'A'.repeat(32)}`)).toBe(false);
		expect(CredentialPlaceholder.isPlaceholder('')).toBe(false);
	});
});
