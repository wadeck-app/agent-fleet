import * as os from 'node:os';
import * as path from 'node:path';

/** Environment variable that overrides the home directory flow resolves (absolute path). */
export const FLOW_HOME_DIR_ENV = 'FLOW_HOME_DIR';

/**
 * The home directory of the user running the process: `FLOW_HOME_DIR` when set (must be an absolute path, otherwise
 * this throws), else the OS home directory (which itself honours HOME / USERPROFILE). Resolved on each call so a test or a
 * wrapper that changes the environment is honoured. This is the one place that reads the OS home directory.
 */
export function hostHomeDirectory(env: NodeJS.ProcessEnv = process.env): string {
	const override = env[FLOW_HOME_DIR_ENV];
	if (override === undefined || override === '') {
		// violations-suppress: shared/no-out-of-repo-path the home directory is the user's own, outside the repo by definition; this helper is the single reader and FLOW_HOME_DIR is the documented override
		return os.homedir();
	}
	if (!path.isAbsolute(override)) {
		throw new Error(`${FLOW_HOME_DIR_ENV} must be an absolute path, got "${override}". Fix or unset the variable.`);
	}
	return override;
}
