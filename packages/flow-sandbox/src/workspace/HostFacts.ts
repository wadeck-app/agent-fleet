import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import { getBareErrorMessage } from 'shared-common/utils/getBareErrorMessage';

/** The system answered with an error that is neither "does not exist" nor "not allowed" (ENOTDIR, EIO, ELOOP, EMFILE...). */
export interface DeviceUnreadable {
	state: 'unreadable';
	/** The OS error code (`unknown` when the thrown value has none). */
	code: string;
	message: string;
}

/**
 * `missing`: the path does not exist. `no-access`: it exists but this process cannot read and write it. `ok`: it can.
 * {@link DeviceUnreadable}: any other error, reported as it is (this answer never throws, so the preflight cannot crash on it).
 */
export type DeviceAccess = 'missing' | 'no-access' | 'ok' | DeviceUnreadable;

/** What the prerequisite check needs to know about the machine it runs on (injected so tests run both platforms anywhere). */
export interface HostFacts {
	platform: NodeJS.Platform;
	deviceAccess(devicePath: string): DeviceAccess;
	/**
	 * macOS only: the launchd session this process runs in (`Aqua` = the logged-in graphical session; `Background` = e.g. started over ssh).
	 * Absent on other platforms; undefined when it cannot be read.
	 */
	loginSession?(): string | undefined;
}

/** The real host: access is the answer of the operating system to an open for read and write by this process. */
export class NodeHostFacts implements HostFacts {
	readonly platform: NodeJS.Platform = process.platform;

	constructor(private readonly access: (path: string, mode: number) => void = fs.accessSync) {}

	loginSession(): string | undefined {
		if (this.platform !== 'darwin') {
			return undefined;
		}
		try {
			return execFileSync('launchctl', ['managername'], {
				encoding: 'utf8',
				timeout: 5000,
				windowsHide: true,
			}).trim();
		} catch {
			return undefined;
		}
	}

	deviceAccess(devicePath: string): DeviceAccess {
		try {
			this.access(devicePath, fs.constants.R_OK | fs.constants.W_OK);
			return 'ok';
		} catch (error) {
			const code = (error as NodeJS.ErrnoException | undefined)?.code;
			if (code === 'ENOENT') {
				return 'missing';
			}
			if (code === 'EACCES' || code === 'EPERM') {
				return 'no-access';
			}
			return {
				state: 'unreadable',
				code: typeof code === 'string' ? code : 'unknown',
				message: getBareErrorMessage(error),
			};
		}
	}
}

/** Name of the TEST-ONLY variable that turns the host (KVM) check off. */
export const SKIP_HOST_CHECKS_VARIABLE = 'FLOW_SANDBOX_SKIP_HOST_CHECKS';

/**
 * The host to check for the machine requirements of a REAL sbx, or undefined when nothing is to be checked:
 * - `SBX_MOCK_PATH` (test only) replaces sbx by a script that starts no virtual machine;
 * - `FLOW_SANDBOX_SKIP_HOST_CHECKS=1` (test only) is for a test that injects the mock another way (the plugin option sbxPath), on a machine
 *   whose /dev/kvm this user cannot open. It calls `warn` once, the caller being responsible for calling this once per start.
 * Any other non-empty value of the skip variable is an error: it is never read as "false" or "true".
 */
export function hostFactsFor(env: NodeJS.ProcessEnv, warn: (message: string) => void): HostFacts | undefined {
	const skip = env[SKIP_HOST_CHECKS_VARIABLE];
	if (skip !== undefined && skip !== '') {
		if (skip !== '1') {
			throw new Error(
				`${SKIP_HOST_CHECKS_VARIABLE} is set to "${skip}", but the only accepted value is exactly 1. This variable is for tests only: unset it in production (to check the host), or set it to 1.`
			);
		}
		warn(
			`WARNING: ${SKIP_HOST_CHECKS_VARIABLE}=1 is set, so the host prerequisites (/dev/kvm) are NOT checked. This is for tests only: unset it in production.`
		);
		return undefined;
	}
	const mock = env['SBX_MOCK_PATH'];
	return mock !== undefined && mock !== '' ? undefined : new NodeHostFacts();
}
