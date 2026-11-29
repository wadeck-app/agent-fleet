import * as fs from 'node:fs';

/** `missing`: the path does not exist. `no-access`: it exists but this process cannot read and write it. */
export type DeviceAccess = 'missing' | 'no-access' | 'ok';

/** What the prerequisite check needs to know about the machine it runs on (injected so tests run both platforms anywhere). */
export interface HostFacts {
	platform: NodeJS.Platform;
	deviceAccess(devicePath: string): DeviceAccess;
}

/** The real host: access is the answer of the operating system to an open for read and write by this process. */
export class NodeHostFacts implements HostFacts {
	readonly platform: NodeJS.Platform = process.platform;

	constructor(private readonly access: (path: string, mode: number) => void = fs.accessSync) {}

	deviceAccess(devicePath: string): DeviceAccess {
		try {
			this.access(devicePath, fs.constants.R_OK | fs.constants.W_OK);
			return 'ok';
		} catch (error) {
			const code = (error as NodeJS.ErrnoException).code;
			if (code === 'ENOENT') return 'missing';
			if (code === 'EACCES' || code === 'EPERM') return 'no-access';
			throw error;
		}
	}
}

/**
 * The host to check for the machine requirements of a REAL sbx. `SBX_MOCK_PATH` (test only) replaces sbx by a script that
 * starts no virtual machine, so there is nothing to check and the result is undefined.
 */
export function hostFactsFor(env: NodeJS.ProcessEnv): HostFacts | undefined {
	const mock = env['SBX_MOCK_PATH'];
	return mock !== undefined && mock !== '' ? undefined : new NodeHostFacts();
}
