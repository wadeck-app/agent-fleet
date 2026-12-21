import { randomInt } from 'node:crypto';

const ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
const TAIL_LENGTH = 32;

/**
 * Placeholder the VM holds instead of the host credential secret (credential variant). sbx swaps it for the real secret.
 * Format `kkph` + 32 random alphanumeric characters with at least one upper-case letter, one lower-case letter and one digit.
 * sbx 0.55.0 does NOT substitute a placeholder made only of lowercase letters and digits (flow-ph-, fwph, gwph, kkph with hex,
 * letters or base36 tails all failed; one upper-case letter, or an upper-case tail, was substituted; measured on the box,
 * FLOW-65; the earlier "32 lowercase hex" reading, FLOW-63, came from a contaminated test: `sbx rm` keeps the secrets of a
 * removed sandbox). The exact rule is unknown: do not change the shape without re-measuring with a fresh sandbox name.
 * Only [A-Za-z0-9], so it matches the endpoint bearer pattern.
 */
export class CredentialPlaceholder {
	static readonly PREFIX = 'kkph';
	/** Shapes of older wrappers (`fwph` + 32 hex, `gwph` + 32 hex, then `flow-ph-...`); still recognised for the actionable message. */
	static readonly LEGACY_PATTERNS: readonly RegExp[] = [/^fwph[0-9a-f]{32}$/, /^gwph[0-9a-f]{32}$/, /^flow-ph-/];

	static generate(): string {
		for (;;) {
			let tail = '';
			for (let index = 0; index < TAIL_LENGTH; index++) tail += ALPHABET[randomInt(ALPHABET.length)];
			// Rejection keeps the rule true by construction (about 6 % of draws are rejected).
			if (/[A-Z]/.test(tail) && /[a-z]/.test(tail) && /[0-9]/.test(tail)) {
				return `${CredentialPlaceholder.PREFIX}${tail}`;
			}
		}
	}

	/** Also true for the `kkph` + lowercase tails of builds 1244 to 1248, which sbx never substituted. */
	static isPlaceholder(value: string): boolean {
		return (
			/^kkph[0-9a-zA-Z]{32}$/.test(value) ||
			CredentialPlaceholder.LEGACY_PATTERNS.some(pattern => pattern.test(value))
		);
	}
}
