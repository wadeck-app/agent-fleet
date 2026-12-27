import { describe, expect, it } from 'vitest';

import {
	PINNED_SBX_VERSION,
	SUPPORTED_SBX_VERSIONS,
	describeSupportedSbxVersions,
	isSbxVersionAtLeast,
	isSupportedSbxVersion,
} from './PinnedSbxVersion';

describe('PinnedSbxVersion', () => {
	it('validates 0.51.0, 0.55.0 and 0.57.0 and keeps the mock pinned to 0.51.0', () => {
		expect(SUPPORTED_SBX_VERSIONS).toEqual(['0.51.0', '0.55.0', '0.57.0']);
		expect(PINNED_SBX_VERSION).toBe('0.51.0');
		expect(isSupportedSbxVersion('0.57.0')).toBe(true);
		expect(isSupportedSbxVersion('0.56.0')).toBe(false);
		expect(describeSupportedSbxVersions()).toBe('0.51.0, 0.55.0 and 0.57.0');
	});

	it('compares versions numerically, not as text', () => {
		expect(isSbxVersionAtLeast('0.57.0', '0.56.0')).toBe(true);
		expect(isSbxVersionAtLeast('0.56.0', '0.56.0')).toBe(true);
		expect(isSbxVersionAtLeast('0.55.0', '0.56.0')).toBe(false);
		expect(isSbxVersionAtLeast('0.100.0', '0.56.0')).toBe(true);
		expect(isSbxVersionAtLeast('1.0.0', '0.56.0')).toBe(true);
		expect(isSbxVersionAtLeast('0.9.0', '0.56.0')).toBe(false);
	});

	it('fails on a version that is not x.y.z instead of guessing an order', () => {
		expect(() => isSbxVersionAtLeast('latest', '0.56.0')).toThrow('Cannot compare sbx version "latest"');
	});
});
