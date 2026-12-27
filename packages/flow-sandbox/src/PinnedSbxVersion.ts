/**
 * The `sbx` versions this package is validated against: each has captured fixtures (fixtures/sbx-<version>/) that the
 * parsers and the mock fidelity tests read. sbx is a 0.x proprietary tool whose JSON shapes already changed once (0.48.0),
 * so any other version is refused rather than tried.
 *
 * To add a version: install it, run `node packages/flow-sandbox/scripts/CaptureSbxFixtures.mjs`, run the gated live checks
 * (`SBX_LIVE=1 node --import tsx packages/flow-sandbox/scripts/live/SbxContractCheck.mjs` first, then SbxLiveCheck.mjs), add a test that parses the new fixtures, then
 * append it here.
 */
export const SUPPORTED_SBX_VERSIONS: readonly string[] = ['0.51.0', '0.55.0', '0.57.0'];

/**
 * The version the sbx MOCK imitates and the default fixtures directory. Moving it means the mock's synthetic parts
 * (see README) were re-checked against that version.
 */
export const PINNED_SBX_VERSION = '0.51.0';

export function isSupportedSbxVersion(version: string): boolean {
	return SUPPORTED_SBX_VERSIONS.includes(version);
}

/** "0.51.0, 0.55.0 and 0.57.0", for messages. */
export function describeSupportedSbxVersions(): string {
	const last = SUPPORTED_SBX_VERSIONS.at(-1);
	if (last === undefined || SUPPORTED_SBX_VERSIONS.length === 1) {
		return SUPPORTED_SBX_VERSIONS.join('');
	}
	return `${SUPPORTED_SBX_VERSIONS.slice(0, -1).join(', ')} and ${last}`;
}

/** True when `version` is `minimum` or later, compared number by number (0.100.0 is later than 0.56.0). A pre-release suffix is ignored. */
export function isSbxVersionAtLeast(version: string, minimum: string): boolean {
	const found = numericParts(version);
	const wanted = numericParts(minimum);
	for (let index = 0; index < wanted.length; index++) {
		const difference = (found[index] ?? 0) - (wanted[index] ?? 0);
		if (difference !== 0) {
			return difference > 0;
		}
	}
	return true;
}

function numericParts(version: string): number[] {
	const match = /^(\d+)\.(\d+)\.(\d+)(?:[-+].*)?$/.exec(version);
	if (match === null) {
		throw new Error(`Cannot compare sbx version "${version}": expected the form x.y.z (for example 0.57.0).`);
	}
	return [Number(match[1]), Number(match[2]), Number(match[3])];
}

/** Where a given sbx release can be downloaded (URL pattern reported by `sbx diagnose`). */
export function sbxReleaseUrl(version: string): string {
	return `https://github.com/docker/sbx-releases/releases/tag/v${version}`;
}

/** The download links of every validated version, for messages. */
export function supportedSbxReleaseUrls(): string {
	return SUPPORTED_SBX_VERSIONS.map(version => `v${version}: ${sbxReleaseUrl(version)}`).join(', ');
}
