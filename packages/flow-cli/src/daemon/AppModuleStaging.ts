// Imported by the updater entry: only node:fs and node:path (the updater bundle has a size limit).
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

const VERSION_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const PARTIAL_MARKER = '.partial-';
/** A partial copy older than this belongs to a run that died. */
const PARTIAL_GRACE_MS = 60 * 60 * 1000;

/** The packaged app-module cannot be copied (unreadable manifest, bad version, copy failed). The message says what to do. */
export class AppModuleStagingError extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'AppModuleStagingError';
	}
}

function readManifestVersion(manifestPath: string): string {
	let raw: string;
	try {
		raw = readFileSync(manifestPath, 'utf8');
	} catch (err) {
		throw new AppModuleStagingError(
			`cannot read ${manifestPath} (${String(err)}): reinstall flow-cli with "npm install -g @wadeck-app/flow-cli"`
		);
	}
	let version: unknown;
	try {
		// violations-suppress: ts/no-unsafe-type-cast a JSON file is untyped at the boundary, the field is checked below
		version = (JSON.parse(raw) as { version?: unknown }).version;
	} catch (err) {
		throw new AppModuleStagingError(`${manifestPath} is not valid JSON (${String(err)})`);
	}
	if (typeof version !== 'string' || !VERSION_PATTERN.test(version)) {
		throw new AppModuleStagingError(
			`${manifestPath} has no usable "version" (letters, digits, . _ - only, got ${JSON.stringify(version)}): it is not a packaged app-module`
		);
	}
	return version;
}

/**
 * Copies the packaged app-module (the folder holding `manifestPath`) to `<stageInto>/<manifest version>/` and returns the
 * manifest path of the copy. app-core loads a registered module IN PLACE from the folder it was given: registering the
 * copy keeps the global package folder free, so `flow cli update` can always rename it (EPERM on that rename was seen
 * when app-core held the package folder, 2026-11-15, 2026-11-19, 2026-12-09). Same layout as task, project and
 * agent-manager (one folder per version). Idempotent and safe to run twice at once: the copy is made beside the target
 * under a name holding the pid, then renamed; an existing target is kept as it is.
 */
export function stageAppModule(manifestPath: string, stageInto: string): string {
	const version = readManifestVersion(manifestPath);
	const target = join(stageInto, version);
	const stagedManifest = join(target, 'manifest.json');
	if (existsSync(stagedManifest)) {
		return stagedManifest;
	}
	const partial = `${target}${PARTIAL_MARKER}${process.pid}`;
	try {
		mkdirSync(stageInto, { recursive: true });
		rmSync(partial, { recursive: true, force: true });
		cpSync(dirname(manifestPath), partial, { recursive: true });
		try {
			renameSync(partial, target);
		} catch (err) {
			// A concurrent run renamed its own copy first: keep that one.
			if (!existsSync(stagedManifest)) {
				throw err;
			}
			rmSync(partial, { recursive: true, force: true });
		}
	} catch (err) {
		rmSync(partial, { recursive: true, force: true });
		throw new AppModuleStagingError(
			`cannot copy ${dirname(manifestPath)} to ${target} (${String(err)}): check the free space and the rights on ${stageInto}`
		);
	}
	return stagedManifest;
}

/**
 * Deletes every other version folder under `stageInto` (and leftover partial copies), keeping the one app-core now serves.
 * Call it only after app-core accepted the registration of `keepManifestPath`; best-effort, returns what it could not delete
 * (a folder app-core still holds on Windows) so the caller can report it.
 */
export function pruneStagedAppModules(
	stageInto: string,
	keepManifestPath: string
): { kept: string; notDeleted: string[] } {
	const kept = basename(dirname(keepManifestPath));
	const notDeleted: string[] = [];
	if (!existsSync(stageInto)) {
		return { kept, notDeleted };
	}
	for (const entry of readdirSync(stageInto)) {
		if (entry === kept) {
			continue;
		}
		// A partial copy may belong to a run that is copying right now: only an old one is a leftover.
		if (
			entry.includes(PARTIAL_MARKER) &&
			Date.now() - statSync(join(stageInto, entry)).mtimeMs < PARTIAL_GRACE_MS
		) {
			continue;
		}
		try {
			rmSync(join(stageInto, entry), { recursive: true, force: true });
		} catch {
			notDeleted.push(entry);
		}
	}
	return { kept, notDeleted };
}
