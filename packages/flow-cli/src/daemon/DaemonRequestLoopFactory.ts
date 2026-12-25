import * as path from 'node:path';

import type { FlowConfig } from '../config/FlowConfig.js';
import type { ProcessRunner } from '../cli/commands/NodeProcessRunner.js';
import { AvailabilityPublisher } from '../requests/AvailabilityPublisher.js';
import { DaemonRunGateway, type DaemonRunGatewayPorts } from '../requests/DaemonRunGateway.js';
import { FileRequestStore } from '../requests/FileRequestStore.js';
import { FileWorkerDirectoryStore } from '../requests/FileWorkerDirectoryStore.js';
import type { RequestStore } from '../requests/RequestStore.js';
import { MachineAvailabilityOutbox } from '../requests/MachineAvailabilityOutbox.js';
import { MachineCli } from '../requests/MachineCli.js';
import { MachineRequestInbox } from '../requests/MachineRequestInbox.js';
import { MachineResultOutbox } from '../requests/MachineResultOutbox.js';
import { RequestLoopRunner } from '../requests/RequestLoopRunner.js';
import { type RequestLog, RequestWorkerLoop } from '../requests/RequestWorkerLoop.js';
import type { WorkerCatalog } from '../requests/WorkerCatalog.js';
import { WorkerDirectory } from '../requests/WorkerDirectory.js';
import type { WorkerDirectoryStore } from '../requests/WorkerDirectoryStore.js';
import { PRESENCE_TOPIC, REGISTRATION_TOPIC } from '../requests/WorkerDocuments.js';

export interface DaemonRequestLoopDeps {
	/** `config.requests`, already validated; at least one of `enabled` (worker role) and `collectWorkers` (coordinator role). */
	settings: FlowConfig['requests'];
	/** The flow config directory: the default stores live in `<configDir>/requests` and `<configDir>/worker-directory`. */
	configDir: string;
	/** Starts the `machine` program (the real NodeProcessRunner in the daemon). */
	processRunner: ProcessRunner;
	gatewayPorts: DaemonRunGatewayPorts;
	/** The flows this machine announces to the coordinator (the project registry in the daemon). */
	catalog: WorkerCatalog;
	/** Run slots of the daemon (`queue.concurrency`). */
	capacity: number;
	/** The flow-cli version, announced in the registration. */
	version: string;
	now: () => Date;
	log: RequestLog;
	/** Tests only: replaces the file store under the config directory. */
	store?: RequestStore;
	/** Tests only: replaces the worker directory store under the config directory. */
	directoryStore?: WorkerDirectoryStore;
}

/** Assembles the request roles of the daemon from its settings and ports. Not started: the caller starts it. */
export class DaemonRequestLoopFactory {
	/**
	 * @throws Error when neither role is on, or the worker role lacks a worker name or a coordinator: the config loader
	 *         refuses that, this guards other callers.
	 */
	static create(deps: DaemonRequestLoopDeps): RequestLoopRunner {
		const { enabled, collectWorkers, workerName, coordinator, pollSeconds, storeDir } = deps.settings;
		if (!enabled && !collectWorkers) {
			throw new Error('The request loop was asked for with neither requests.enabled (worker) nor requests.collectWorkers (coordinator). Fix: set one of them in config.yml.');
		}
		if (enabled && (workerName === undefined || coordinator === undefined)) {
			throw new Error('The worker loop was asked for without requests.workerName and requests.coordinator. Fix: set both in config.yml, or set requests.enabled to false.');
		}
		const machine = new MachineCli(deps.processRunner);
		const pollMs = pollSeconds * 1000;
		const directory = collectWorkers
			? new WorkerDirectory({
					registrations: new MachineRequestInbox(machine, deps.log, REGISTRATION_TOPIC),
					presences: new MachineRequestInbox(machine, deps.log, PRESENCE_TOPIC),
					store: deps.directoryStore ?? new FileWorkerDirectoryStore(FileWorkerDirectoryStore.defaultDirectory(deps.configDir)),
					log: deps.log,
				})
			: undefined;
		if (!enabled || workerName === undefined || coordinator === undefined) {
			return new RequestLoopRunner({ directory, pollMs, log: deps.log });
		}
		const store = deps.store ?? new FileRequestStore(storeDir ?? path.join(deps.configDir, 'requests'));
		const loop = new RequestWorkerLoop({
			inbox: new MachineRequestInbox(machine, deps.log),
			outbox: new MachineResultOutbox(machine, deps.log),
			gateway: new DaemonRunGateway(deps.gatewayPorts),
			store,
			workerName,
			now: deps.now,
			log: deps.log,
		});
		const availability = new AvailabilityPublisher({
			outbox: new MachineAvailabilityOutbox(machine, deps.log),
			catalog: deps.catalog,
			store,
			workerName,
			coordinator,
			capacity: deps.capacity,
			version: deps.version,
			now: deps.now,
			log: deps.log,
		});
		return new RequestLoopRunner({ loop, availability, directory, pollMs, log: deps.log });
	}
}
