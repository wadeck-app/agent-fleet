import { describe, expect, it } from 'vitest';

import { CredentialPlaceholder } from './CredentialPlaceholder';

describe('CredentialPlaceholder', () => {
	it('generates gwph plus 32 lowercase hex characters, different each time', () => {
		const a = CredentialPlaceholder.generate();
		const b = CredentialPlaceholder.generate();

		expect(a).toMatch(/^gwph[0-9a-f]{32}$/);
		expect(a).not.toBe(b);
	});

	it('matches the endpoint bearer pattern (no hyphen)', () => {
		expect(`Bearer ${CredentialPlaceholder.generate()}`).toMatch(/^Bearer ([A-Za-z0-9._~+/=-]{16,512})$/);
	});

	it('recognises the current, the previous (fwph) and the legacy (flow-ph-) shapes', () => {
		expect(CredentialPlaceholder.isPlaceholder(CredentialPlaceholder.generate())).toBe(true);
		expect(CredentialPlaceholder.isPlaceholder(`fwph${'a'.repeat(32)}`)).toBe(true);
		expect(CredentialPlaceholder.isPlaceholder(`flow-ph-${'a'.repeat(32)}`)).toBe(true);
	});

	it('rejects real secrets and malformed values', () => {
		expect(CredentialPlaceholder.isPlaceholder('f'.repeat(64))).toBe(false);
		expect(CredentialPlaceholder.isPlaceholder(`gwph${'a'.repeat(31)}`)).toBe(false);
		expect(CredentialPlaceholder.isPlaceholder(`gwph${'A'.repeat(32)}`)).toBe(false);
		expect(CredentialPlaceholder.isPlaceholder('')).toBe(false);
	});
});
