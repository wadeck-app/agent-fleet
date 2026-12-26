import * as path from 'node:path';

import type { FlowConfig } from '../config/FlowConfig.js';
import type { ProcessRunner } from '../cli/commands/NodeProcessRunner.js';
import { DistributeRegistrationBroadcast } from '../distribute/DistributeRegistrationBroadcast.js';
import { AvailabilityPublisher } from '../requests/AvailabilityPublisher.js';
import type { AnnouncementStateStore } from '../requests/AnnouncementStateStore.js';
import { DaemonRunGateway, type DaemonRunGatewayPorts } from '../requests/DaemonRunGateway.js';
import { FileAnnouncementStateStore } from '../requests/FileAnnouncementStateStore.js';
import { FileRequestStore } from '../requests/FileRequestStore.js';
import type { RequestStore } from '../requests/RequestStore.js';
import { MachineCli } from '../requests/MachineCli.js';
import { MachineRequestInbox } from '../requests/MachineRequestInbox.js';
import { MachineResultOutbox } from '../requests/MachineResultOutbox.js';
import { RequestLoopRunner } from '../requests/RequestLoopRunner.js';
import { type RequestLog, RequestWorkerLoop } from '../requests/RequestWorkerLoop.js';
import type { WorkerCatalog } from '../requests/WorkerCatalog.js';

export interface DaemonRequestLoopDeps {
	/** `config.requests`, already validated; `enabled` (worker role) must be true. */
	settings: FlowConfig['requests'];
	/** The flow config directory: the default request store lives in `<configDir>/requests`. */
	configDir: string;
	/** Starts the `machine` program (the real NodeProcessRunner in the daemon). */
	processRunner: ProcessRunner;
	gatewayPorts: DaemonRunGatewayPorts;
	/** The flows this machine registers in the replicated worker directory (the project registry in the daemon). */
	catalog: WorkerCatalog;
	/** The flow-cli version, announced in the registration. */
	version: string;
	now: () => Date;
	log: RequestLog;
	/** Tests only: replaces the file store under the config directory. */
	store?: RequestStore;
	/** Tests only: replaces the announcement state store next to the request records. */
	announcementStore?: AnnouncementStateStore;
}

/** Assembles the request role of the daemon from its settings and ports. Not started: the caller starts it. */
export class DaemonRequestLoopFactory {
	/**
	 * @throws Error when the worker role is off or lacks a worker name: the config loader refuses that, this guards other callers.
	 */
	static create(deps: DaemonRequestLoopDeps): RequestLoopRunner {
		const { enabled, workerName, pollSeconds, storeDir } = deps.settings;
		if (!enabled) {
			throw new Error('The request loop was asked for without requests.enabled. Fix: set requests.enabled (and requests.workerName) in config.yml.');
		}
		if (workerName === undefined) {
			throw new Error('The worker loop was asked for without requests.workerName. Fix: set it in config.yml, or set requests.enabled to false.');
		}
		const machine = new MachineCli(deps.processRunner);
		const requestsDirectory = storeDir ?? path.join(deps.configDir, 'requests');
		const loop = new RequestWorkerLoop({
			inbox: new MachineRequestInbox(machine, deps.log),
			outbox: new MachineResultOutbox(machine, deps.log),
			gateway: new DaemonRunGateway(deps.gatewayPorts),
			store: deps.store ?? new FileRequestStore(requestsDirectory),
			workerName,
			now: deps.now,
			log: deps.log,
		});
		const availability = new AvailabilityPublisher({
			broadcast: new DistributeRegistrationBroadcast(
				machine,
				deps.announcementStore ?? new FileAnnouncementStateStore(FileAnnouncementStateStore.defaultFile(requestsDirectory)),
				deps.log,
				deps.now
			),
			catalog: deps.catalog,
			workerName,
			version: deps.version,
			now: deps.now,
			log: deps.log,
		});
		return new RequestLoopRunner({ loop, availability, pollMs: pollSeconds * 1000, log: deps.log });
	}
}
