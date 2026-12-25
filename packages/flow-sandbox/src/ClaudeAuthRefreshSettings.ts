import * as fs from 'node:fs';
import * as path from 'node:path';

import { SandboxError } from './SandboxError';

export type AuthRefreshOutcome = 'created' | 'merged' | 'unchanged' | 'kept-existing';

/**
 * Writes `awsAuthRefresh` into the `settings.json` of the Claude store (`CLAUDE_CONFIG_DIR`, under `<meta>/sessions/claude`), so
 * Claude runs the VM renew script when its AWS credentials are expired. Every other key of an existing file is kept; an existing
 * `awsAuthRefresh` with another value is the operator's and is kept too (the outcome says so). A file that is not a JSON object is
 * never overwritten: it throws with the path.
 */
export class ClaudeAuthRefreshSettings {
	static readonly FILE = 'settings.json';

	static apply(storeDirectory: string, command: string): AuthRefreshOutcome {
		const file = path.join(storeDirectory, ClaudeAuthRefreshSettings.FILE);
		let settings: Record<string, unknown> = {};
		const existed = fs.existsSync(file);
		if (existed) {
			let parsed: unknown;
			try {
				parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
			} catch (error) {
				throw new SandboxError(
					'invalid-options',
					`Cannot merge awsAuthRefresh into ${file}: it is not valid JSON (${error instanceof Error ? error.message : String(error)}). Fix or remove the file; the wrapper does not overwrite it.`,
					{ cause: error }
				);
			}
			if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
				throw new SandboxError(
					'invalid-options',
					`Cannot merge awsAuthRefresh into ${file}: its content is not a JSON object. Fix or remove the file; the wrapper does not overwrite it.`
				);
			}
			settings = parsed as Record<string, unknown>;
			if ('awsAuthRefresh' in settings) {
				return settings['awsAuthRefresh'] === command ? 'unchanged' : 'kept-existing';
			}
		}
		fs.writeFileSync(file, `${JSON.stringify({ ...settings, awsAuthRefresh: command }, null, 2)}\n`, 'utf8');
		return existed ? 'merged' : 'created';
	}
}
