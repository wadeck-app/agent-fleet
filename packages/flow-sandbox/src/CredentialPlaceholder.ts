import { randomBytes } from 'node:crypto';

/**
 * Placeholder the VM holds instead of the host credential secret (credential variant). sbx swaps it for the real secret.
 * Format `fwph` + 32 lowercase hex: sbx 0.55.0 does not substitute `flow-ph-` placeholders but does substitute
 * alphanumeric ones (measured on the box). Only [a-z0-9], so it matches the endpoint bearer pattern.
 */
export class CredentialPlaceholder {
	static readonly PREFIX = 'fwph';
	/** Prefix of the older relay/bridge variant and of older wrappers; still recognised for the actionable message. */
	static readonly LEGACY_PREFIX = 'flow-ph-';

	static generate(): string {
		return `${CredentialPlaceholder.PREFIX}${randomBytes(16).toString('hex')}`;
	}

	static isPlaceholder(value: string): boolean {
		return /^fwph[0-9a-f]{32}$/.test(value) || value.startsWith(CredentialPlaceholder.LEGACY_PREFIX);
	}
}
