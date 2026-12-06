/**
 * The `sbx` versions this package is validated against: each has captured fixtures (fixtures/sbx-<version>/) that the
 * parsers and the mock fidelity tests read. sbx is a 0.x proprietary tool whose JSON shapes already changed once (0.48.0),
 * so any other version is refused rather than tried.
 *
 * To add a version: install it, run `node packages/flow-sandbox/scripts/CaptureSbxFixtures.mjs`, run the gated live check
 * (`SBX_LIVE=1 npx tsx packages/flow-sandbox/scripts/live/SbxLiveCheck.mjs`), add a test that parses the new fixtures, then
 * append it here.
 */
export const SUPPORTED_SBX_VERSIONS: readonly string[] = ['0.51.0', '0.55.0'];

/**
 * The version the sbx MOCK imitates and the default fixtures directory. Moving it means the mock's synthetic parts
 * (see README) were re-checked against that version.
 */
export const PINNED_SBX_VERSION = '0.51.0';

export function isSupportedSbxVersion(version: string): boolean {
	return SUPPORTED_SBX_VERSIONS.includes(version);
}

/** "0.51.0 and 0.55.0", for messages. */
export function describeSupportedSbxVersions(): string {
	return SUPPORTED_SBX_VERSIONS.join(' and ');
}

/** Where a given sbx release can be downloaded (URL pattern reported by `sbx diagnose`). */
export function sbxReleaseUrl(version: string): string {
	return `https://github.com/docker/sbx-releases/releases/tag/v${version}`;
}

/** The download links of every validated version, for messages. */
export function supportedSbxReleaseUrls(): string {
	return SUPPORTED_SBX_VERSIONS.map(version => `v${version}: ${sbxReleaseUrl(version)}`).join(', ');
}
