import { describeRegistration, describeRegistrationFailure, registerModule } from '@wadeck-app/app-core-sdk/register';
import { getBareErrorMessage } from 'shared-common/utils/getBareErrorMessage';

import { AppModuleStagingError, pruneStagedAppModules, stageAppModule } from './AppModuleStaging';

export interface AppCoreDiagnostic {
	level: 'info' | 'error';
	source: string;
	message: string;
}

/**
 * Tells a running app-core where an app-module of flow lives (POST /api/modules/register, which also reloads a
 * module it already knows). Everything app-core answers is reported through `logDiagnostic`, a refusal with
 * its own reason at error level. app-core being absent is a normal state (the SDK answers `deferred` or
 * `skipped`), reported as information, not as an error. Best-effort: never throws, so neither the daemon
 * start nor an update can be broken by it.
 */
export async function registerWithAppCore(
	manifestPath: string,
	logDiagnostic: (entry: AppCoreDiagnostic) => void,
	/** Must equal the `id` of the manifest: app-core refuses a registration under another id. */
	moduleId: string,
	/**
	 * A packaged install: the module is copied to `<stageInto>/<version>/` and the COPY is registered, so app-core never
	 * holds the folder of the global package (`flow cli update` renames it). Left out for a source checkout or a dev build.
	 */
	stageInto?: string
): Promise<void> {
	const report = (entry: AppCoreDiagnostic): void => {
		try {
			logDiagnostic(entry);
		} catch (err) {
			// The sink failed (full disk...): the daemon must start anyway, so say it on stderr.
			process.stderr.write(`[flow] app-core registration: cannot record "${entry.message}": ${String(err)}\n`);
		}
	};
	let registeredPath = manifestPath;
	if (stageInto !== undefined) {
		try {
			registeredPath = stageAppModule(manifestPath, stageInto);
		} catch (err) {
			// Not registering the package folder instead: that is the exposure staging removes, and a silent fallback would hide it.
			const reason = err instanceof AppModuleStagingError ? getBareErrorMessage(err) : String(err);
			report({
				level: 'error',
				source: 'AppCoreRegistration',
				message: `app-module "${moduleId}" NOT registered with app-core: ${reason}`,
			});
			return;
		}
	}
	try {
		const outcome = await registerModule({ id: moduleId, manifestPath: registeredPath });
		report({
			level: outcome.status === 'refused' ? 'error' : 'info',
			source: 'AppCoreRegistration',
			message: describeRegistration(outcome, moduleId),
		});
		// Only once app-core took the copy (or will, when its requirement arrives): older copies are of no use any more.
		if (stageInto !== undefined && (outcome.status === 'registered' || outcome.status === 'deferred')) {
			const pruned = pruneStagedAppModulesSafely(stageInto, registeredPath, moduleId, report);
			if (pruned !== undefined && pruned.notDeleted.length > 0) {
				report({
					level: 'info',
					source: 'AppCoreRegistration',
					message: `older copies of "${moduleId}" kept in ${stageInto} (${pruned.notDeleted.join(', ')}): something still holds them, they are deleted at the next registration`,
				});
			}
		}
	} catch (err) {
		report({ level: 'error', source: 'AppCoreRegistration', message: describeRegistrationFailure(err) });
	}
}

function pruneStagedAppModulesSafely(
	stageInto: string,
	registeredPath: string,
	moduleId: string,
	report: (entry: AppCoreDiagnostic) => void
): ReturnType<typeof pruneStagedAppModules> | undefined {
	try {
		return pruneStagedAppModules(stageInto, registeredPath);
	} catch (err) {
		report({
			level: 'info',
			source: 'AppCoreRegistration',
			message: `app-module "${moduleId}" is registered, but its older copies in ${stageInto} could not be listed or deleted (${String(err)})`,
		});
		return undefined;
	}
}
