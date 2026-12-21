import { randomBytes } from 'node:crypto';

/**
 * Placeholder the VM holds instead of the host credential secret (credential variant). sbx swaps it for the real secret.
 * Format `gwph` + 32 lowercase hex. sbx 0.55.0's substitution rule is unknown: `flow-ph-` and `fwph` + hex were NOT
 * substituted, `gwph` + hex was (measured on the box). Do not change the shape without re-measuring.
 * Only [a-z0-9], so it matches the endpoint bearer pattern.
 */
export class CredentialPlaceholder {
	static readonly PREFIX = 'gwph';
	/** Shapes of older wrappers (`fwph` + 32 hex, then `flow-ph-...`); still recognised for the actionable message. */
	static readonly LEGACY_PATTERNS: readonly RegExp[] = [/^fwph[0-9a-f]{32}$/, /^flow-ph-/];

	static generate(): string {
		return `${CredentialPlaceholder.PREFIX}${randomBytes(16).toString('hex')}`;
	}

	static isPlaceholder(value: string): boolean {
		return (
			/^gwph[0-9a-f]{32}$/.test(value) ||
			CredentialPlaceholder.LEGACY_PATTERNS.some(pattern => pattern.test(value))
		);
	}
}
