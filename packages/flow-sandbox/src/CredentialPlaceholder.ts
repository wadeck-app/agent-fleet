import { randomBytes } from 'node:crypto';

/**
 * Placeholder the VM holds instead of the host credential secret (credential variant). sbx swaps it for the real secret.
 * Format `kkph` + 32 lowercase hex. sbx 0.55.0's substitution rule is unknown: on the box the placeholder of the secret
 * registered at sandbox creation was NOT substituted for `flow-ph-`, `fwph` nor `gwph` (manual secrets sharing the
 * prefix of that one failed too); other prefixes, `kkph` among them, worked as manual secrets. Do not change the shape
 * without re-measuring.
 * Only [a-z0-9], so it matches the endpoint bearer pattern.
 */
export class CredentialPlaceholder {
	static readonly PREFIX = 'kkph';
	/** Shapes of older wrappers (`fwph` + 32 hex, `gwph` + 32 hex, then `flow-ph-...`); still recognised for the actionable message. */
	static readonly LEGACY_PATTERNS: readonly RegExp[] = [/^fwph[0-9a-f]{32}$/, /^gwph[0-9a-f]{32}$/, /^flow-ph-/];

	static generate(): string {
		return `${CredentialPlaceholder.PREFIX}${randomBytes(16).toString('hex')}`;
	}

	static isPlaceholder(value: string): boolean {
		return (
			/^kkph[0-9a-f]{32}$/.test(value) ||
			CredentialPlaceholder.LEGACY_PATTERNS.some(pattern => pattern.test(value))
		);
	}
}
