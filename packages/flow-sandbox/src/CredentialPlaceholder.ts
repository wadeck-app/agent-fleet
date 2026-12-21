import { randomInt } from 'node:crypto';

const ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyz';
const TAIL_LENGTH = 32;
const HEX_ONLY_TAIL = /^[0-9a-f]+$/;

/**
 * Placeholder the VM holds instead of the host credential secret (credential variant). sbx swaps it for the real secret.
 * Format `kkph` + 32 random base36 characters (0-9a-z, at least one outside 0-9a-f). sbx 0.55.0 does NOT substitute a
 * placeholder whose tail is exactly 32 lowercase hex characters (any prefix: flow-ph-, fwph, gwph, kkph; measured on the
 * box, FLOW-63), while letters, uppercase hex and other lengths are substituted. Never make the tail exactly 32 lowercase
 * hex. Only [a-z0-9], so it matches the endpoint bearer pattern.
 */
export class CredentialPlaceholder {
	static readonly PREFIX = 'kkph';
	/** Shapes of older wrappers (`fwph` + 32 hex, `gwph` + 32 hex, then `flow-ph-...`); still recognised for the actionable message. */
	static readonly LEGACY_PATTERNS: readonly RegExp[] = [/^fwph[0-9a-f]{32}$/, /^gwph[0-9a-f]{32}$/, /^flow-ph-/];

	static generate(): string {
		for (;;) {
			let tail = '';
			for (let index = 0; index < TAIL_LENGTH; index++) tail += ALPHABET[randomInt(ALPHABET.length)];
			// Probability about 1e-11: the loop exists to make the rule hold by construction, not by luck.
			if (!HEX_ONLY_TAIL.test(tail)) return `${CredentialPlaceholder.PREFIX}${tail}`;
		}
	}

	/** Also true for the `kkph` + 32 hex of builds 1244 to 1247, which sbx never substituted. */
	static isPlaceholder(value: string): boolean {
		return (
			/^kkph[0-9a-z]{32}$/.test(value) ||
			CredentialPlaceholder.LEGACY_PATTERNS.some(pattern => pattern.test(value))
		);
	}
}
