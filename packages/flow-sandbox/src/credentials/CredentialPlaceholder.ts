import { randomInt } from 'node:crypto';

const ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
const TAIL_LENGTH = 32;

/**
 * Placeholder the VM holds instead of the host credential secret (credential variant). sbx swaps it for the real secret.
 * Format `kkph` + 32 random alphanumeric characters with at least one upper-case letter, one lower-case letter and one digit.
 * The shape is NOT known to matter: FLOW-66 measured, with an independent echo server, that sbx 0.55.0 forwards the
 * placeholder unchanged over plain HTTP whatever its shape (earlier shape findings came from our endpoint's own detection,
 * and from `sbx rm` keeping the secrets of a removed sandbox). Only [A-Za-z0-9], so it matches the endpoint bearer pattern.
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

	/** Also true for the `kkph` + lowercase tails of builds 1244 to 1248. */
	static isPlaceholder(value: string): boolean {
		return (
			/^kkph[0-9a-zA-Z]{32}$/.test(value) ||
			CredentialPlaceholder.LEGACY_PATTERNS.some(pattern => pattern.test(value))
		);
	}
}
