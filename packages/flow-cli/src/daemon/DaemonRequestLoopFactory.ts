import * as path from 'node:path';

import type { FlowConfig } from '../config/FlowConfig.js';
import type { ProcessRunner } from '../cli/commands/NodeProcessRunner.js';
import { AvailabilityPublisher } from '../requests/AvailabilityPublisher.js';
import { DaemonRunGateway, type DaemonRunGatewayPorts } from '../requests/DaemonRunGateway.js';
import { FileRequestStore } from '../requests/FileRequestStore.js';
import type { RequestStore } from '../requests/RequestStore.js';
import { MachineAvailabilityOutbox } from '../requests/MachineAvailabilityOutbox.js';
import { MachineCli } from '../requests/MachineCli.js';
import { MachineRequestInbox } from '../requests/MachineRequestInbox.js';
import { MachineResultOutbox } from '../requests/MachineResultOutbox.js';
import { RequestLoopRunner } from '../requests/RequestLoopRunner.js';
import { type RequestLog, RequestWorkerLoop } from '../requests/RequestWorkerLoop.js';
import type { WorkerCatalog } from '../requests/WorkerCatalog.js';

export interface DaemonRequestLoopDeps {
	/** `config.requests`, already validated and enabled. */
	settings: FlowConfig['requests'];
	/** The flow config directory: the default store lives in `<configDir>/requests`. */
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
}

/** Assembles the request loop of the daemon from its settings and ports. Not started: the caller starts it. */
export class DaemonRequestLoopFactory {
	/** @throws Error when the settings are not enabled with a worker name and a coordinator: the config loader refuses that, this guards other callers. */
	static create(deps: DaemonRequestLoopDeps): RequestLoopRunner {
		const { enabled, workerName, coordinator, pollSeconds, storeDir } = deps.settings;
		if (!enabled || workerName === undefined || coordinator === undefined) {
			throw new Error(
				'The request loop was asked for without requests.enabled, requests.workerName and requests.coordinator. Fix: set all three in config.yml.'
			);
		}
		const machine = new MachineCli(deps.processRunner);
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
		return new RequestLoopRunner({ loop, availability, pollMs: pollSeconds * 1000, log: deps.log });
	}
}
