import { access, constants, lstat } from 'node:fs/promises';
import nodePath, { type PlatformPath } from 'node:path';
import { createLogger } from 'shared-common/logger';

const log = createLogger('WorkspacePathValidator');

/**
 * Service responsible for validating and securing workspace paths
 */
export class WorkspacePathValidator {
	/**
	 * @param pathApi - Path flavour used to judge paths. Defaults to the host flavour; tests inject
	 * `path.win32` / `path.posix` so both behaviours are covered on any host.
	 */
	constructor(private readonly pathApi: PlatformPath = nodePath) {}

	// System directories that should never be used as workspace paths
	private readonly FORBIDDEN_PATHS_WINDOWS = [
		// violations-suppress: shared/no-out-of-repo-path these paths are listed to FORBID workspace creation inside system directories; they are matched against user input, not resolved
		'C:\\Windows',
		// violations-suppress: shared/no-out-of-repo-path these paths are listed to FORBID workspace creation inside system directories; they are matched against user input, not resolved
		'C:\\Program Files',
		// violations-suppress: shared/no-out-of-repo-path these paths are listed to FORBID workspace creation inside system directories; they are matched against user input, not resolved
		'C:\\Program Files (x86)',
		// violations-suppress: shared/no-out-of-repo-path these paths are listed to FORBID workspace creation inside system directories; they are matched against user input, not resolved
		'C:\\ProgramData',
		// violations-suppress: shared/no-out-of-repo-path these paths are listed to FORBID workspace creation inside system directories; they are matched against user input, not resolved
		'C:\\System',
	];

	private readonly FORBIDDEN_PATHS_UNIX = [
		'/etc',
		'/bin',
		'/sbin',
		'/usr/bin',
		'/usr/sbin',
		'/sys',
		'/proc',
		'/boot',
	];

	/**
	 * Validate a path for workspace creation
	 *
	 * @param path - Path to validate
	 * @throws Error if path is invalid or unsafe
	 */
	async validatePath(path: string): Promise<void> {
		// Check if path is absolute
		if (!this.isPathAbsolute(path)) {
			throw new Error('Path must be absolute');
		}

		// Check for path traversal
		if (!this.isPathSafe(path)) {
			throw new Error('Path contains unsafe characters or traversal attempts');
		}

		// Check if path is in a forbidden system directory
		if (this.isSystemDirectory(path)) {
			throw new Error('Cannot create workspace in system directories');
		}

		// Check write permissions (if parent exists)
		const canWrite = await this.isPathWritable(path);
		if (!canWrite) {
			throw new Error('Permission denied - cannot write to path');
		}
	}

	/**
	 * Check if path is absolute
	 */
	isPathAbsolute(path: string): boolean {
		return this.pathApi.isAbsolute(path);
	}

	/**
	 * Check if path is safe (no traversal attempts, no symlink exploits)
	 */
	isPathSafe(path: string): boolean {
		try {
			// Normalize the path to resolve . and ..
			const normalizedPath = this.pathApi.normalize(path);
			const resolvedPath = this.pathApi.resolve(path);

			// Check if normalized path differs significantly (indicates traversal attempt)
			// After normalization, the path should be the same as the resolved path
			if (normalizedPath !== resolvedPath) {
				log.warn('Path traversal detected', { path, normalizedPath, resolvedPath });
				return false;
			}

			// Check for .. segments in the normalized path
			// After normalization, there should be no .. segments
			if (normalizedPath.includes(`..${this.pathApi.sep}`) || normalizedPath.includes(`${this.pathApi.sep}..`)) {
				log.warn('Path contains .. segments after normalization', { path, normalizedPath });
				return false;
			}

			// Check for null bytes (path injection attempt)
			if (path.includes('\0')) {
				log.warn('Path contains null bytes', { path });
				return false;
			}

			return true;
		} catch (error) {
			log.error('Error validating path safety', { path, error });
			return false;
		}
	}

	/**
	 * Check if path is a system directory or lies below one.
	 *
	 * Decision: compare on path-segment boundaries (equal to the system directory, or starting with
	 * it followed by a separator) instead of a raw `startsWith`, which refused near-miss names such
	 * as `/etcetera`, `/usr2` or `<drive>:\WindowsFoo`. The path is normalized first (so `/etc/../etcetera`
	 * is judged as `/etcetera`) and trailing separators are dropped. Case folding follows the injected
	 * flavour: insensitive on win32, sensitive on posix. Each flavour is checked against its own list.
	 */
	private isSystemDirectory(path: string): boolean {
		const isWindows = this.pathApi.sep === '\\';
		const fold = (value: string): string => (isWindows ? value.toLowerCase() : value);
		const stripTrailingSeparators = (value: string): string => {
			let end = value.length;
			while (end > 1 && (value[end - 1] === this.pathApi.sep || value[end - 1] === '/')) {
				end--;
			}
			return value.slice(0, end);
		};

		const candidate = fold(stripTrailingSeparators(this.pathApi.normalize(path)));
		const forbiddenPaths = isWindows ? this.FORBIDDEN_PATHS_WINDOWS : this.FORBIDDEN_PATHS_UNIX;

		return forbiddenPaths.some((forbiddenPath) => {
			const forbidden = fold(stripTrailingSeparators(this.pathApi.normalize(forbiddenPath)));
			return candidate === forbidden || candidate.startsWith(forbidden + this.pathApi.sep);
		});
	}

	/**
	 * Check if path or its parent directory is writable
	 */
	async isPathWritable(path: string): Promise<boolean> {
		try {
			// Check if path exists
			const exists = await this.pathExists(path);

			if (exists) {
				// Path exists, check if it's writable
				try {
					await access(path, constants.W_OK);
					return true;
				} catch {
					return false;
				}
			} else {
				// Path doesn't exist, check if parent directory is writable
				const parentPath = this.pathApi.resolve(path, '..');

				// Check if parent exists
				const parentExists = await this.pathExists(parentPath);
				if (!parentExists) {
					// Parent doesn't exist either, we'll need to create it
					// Check grandparent directory instead
					const grandparentPath = this.pathApi.resolve(parentPath, '..');
					const grandparentExists = await this.pathExists(grandparentPath);

					if (!grandparentExists) {
						// Can't determine writability if grandparent doesn't exist
						log.warn('Cannot determine writability - grandparent directory does not exist', {
							path,
							grandparentPath,
						});
						return false;
					}

					try {
						await access(grandparentPath, constants.W_OK);
						return true;
					} catch {
						return false;
					}
				}

				// Parent exists, check if it's writable
				try {
					await access(parentPath, constants.W_OK);
					return true;
				} catch {
					return false;
				}
			}
		} catch (error) {
			log.error('Error checking path writability', { path, error });
			return false;
		}
	}

	/**
	 * Check if path exists
	 */
	async pathExists(path: string): Promise<boolean> {
		try {
			await lstat(path);
			return true;
		} catch {
			return false;
		}
	}

	/**
	 * Check if path is a directory
	 */
	async isDirectory(path: string): Promise<boolean> {
		try {
			const stats = await lstat(path);
			return stats.isDirectory();
		} catch {
			return false;
		}
	}

	/**
	 * Check if directory is empty
	 */
	async isDirectoryEmpty(path: string): Promise<boolean> {
		try {
			const { readdir } = await import('fs/promises');
			const files = await readdir(path);
			return files.length === 0;
		} catch {
			return false;
		}
	}
}
