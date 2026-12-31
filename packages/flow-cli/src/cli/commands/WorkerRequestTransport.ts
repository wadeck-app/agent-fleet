import * as path from 'node:path';

import { FlowConfigLoader } from '#config/FlowConfig.js';
import { InMemoryAnnouncementStateStore } from '#requests/InMemoryAnnouncementStateStore.js';
import type { RequestTransport } from '#requests/RequestTransport.js';
import { RequestTransportFactory } from '#requests/RequestTransportFactory.js';
import type { WorkerDirectoryStore } from '#requests/WorkerDirectoryStore.js';
import type { ProcessRunner } from './NodeProcessRunner.js';

/** The configured transport for a command that reads the worker directory and the online state, then exits. */
export class WorkerRequestTransport {
	/**
	 * @throws Error when the config is invalid, or when the transport is `local` while the directory holds other machines:
	 *         answering "offline" for them would hide that the transport is not configured.
	 */
	static async open(configDir: string, processRunner: ProcessRunner, directory: WorkerDirectoryStore): Promise<RequestTransport> {
		const configFile = path.join(configDir, 'config.yml');
		const { transport, workerName } = FlowConfigLoader.load(configFile).requests;
		if (transport === 'local') {
			const others = (await directory.list()).map(entry => entry.machine).filter(machine => machine !== workerName);
			if (others.length > 0) {
				throw new Error(
					`The worker directory holds registrations of other machines (${others.sort().join(', ')}) but requests.transport is local. ` +
						`Fix: add the line "  transport: distribute" under "requests:" in "${configFile}" (create "requests:" if it is missing).`
				);
			}
		}
		return RequestTransportFactory.open(transport, {
			processRunner,
			// Nothing is logged or announced: these commands only read.
			log: () => undefined,
			now: () => new Date(),
			announcementStore: new InMemoryAnnouncementStateStore(),
			workerName,
		});
	}
}
