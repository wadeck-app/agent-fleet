import * as path from 'node:path';

import type { ProcessRunner } from '../cli/commands/NodeProcessRunner.js';
import type { FlowConfig } from '../config/FlowConfig.js';
import type { AnnouncementStateStore } from '../requests/AnnouncementStateStore.js';
import { AvailabilityPublisher } from '../requests/AvailabilityPublisher.js';
import { DaemonRunGateway, type DaemonRunGatewayPorts } from '../requests/DaemonRunGateway.js';
import { FileAnnouncementStateStore } from '../requests/FileAnnouncementStateStore.js';
import { FileRequestStore } from '../requests/FileRequestStore.js';
import { RequestLoopRunner } from '../requests/RequestLoopRunner.js';
import type { RequestStore } from '../requests/RequestStore.js';
import type { RequestTransport } from '../requests/RequestTransport.js';
import { RequestTransportFactory } from '../requests/RequestTransportFactory.js';
import { type RequestLog, RequestWorkerLoop } from '../requests/RequestWorkerLoop.js';
import type { WorkerCatalog } from '../requests/WorkerCatalog.js';

export interface DaemonRequestTransportDeps {
	/** `config.requests`, already validated. */
	settings: FlowConfig['requests'];
	/** The flow config directory: the default request store lives in `<configDir>/requests`. */
	configDir: string;
	/** Starts external programs for a networked transport (the real NodeProcessRunner in the daemon). */
	processRunner: ProcessRunner;
	now: () => Date;
	log: RequestLog;
	/** Tests only: replaces the announcement state store next to the request records. */
	announcementStore?: AnnouncementStateStore;
}

export interface DaemonRequestLoopDeps extends DaemonRequestTransportDeps {
	/** Built by {@link DaemonRequestLoopFactory.openTransport}; the caller disposes it after the loop stopped. */
	transport: RequestTransport;
	gatewayPorts: DaemonRunGatewayPorts;
	/** The flows this machine registers in the replicated worker directory (the project registry in the daemon). */
	catalog: WorkerCatalog;
	/** The flow-cli version, announced in the registration. */
	version: string;
	/** Tests only: replaces the file store under the config directory. */
	store?: RequestStore;
}

function requestsDirectoryOf({ settings, configDir }: DaemonRequestTransportDeps): string {
	return settings.storeDir ?? path.join(configDir, 'requests');
}

/** Assembles the request role of the daemon from its settings and ports. Not started: the caller starts it. */
export class DaemonRequestLoopFactory {
	/** The transport of `requests.transport`, separate from `create` because building an extension is asynchronous. */
	static openTransport(deps: DaemonRequestTransportDeps): Promise<RequestTransport> {
		return RequestTransportFactory.open(deps.settings.transport, {
			processRunner: deps.processRunner,
			log: deps.log,
			now: deps.now,
			announcementStore: deps.announcementStore ?? new FileAnnouncementStateStore(FileAnnouncementStateStore.defaultFile(requestsDirectoryOf(deps))),
			workerName: deps.settings.workerName,
		});
	}

	/**
	 * @throws Error when the worker role is off or lacks a worker name: the config loader refuses that, this guards other callers.
	 */
	static create(deps: DaemonRequestLoopDeps): RequestLoopRunner {
		const { enabled, workerName, pollSeconds } = deps.settings;
		if (!enabled) {
			throw new Error('The request loop was asked for without requests.enabled. Fix: set requests.enabled (and requests.workerName) in config.yml.');
		}
		if (workerName === undefined) {
			throw new Error('The worker loop was asked for without requests.workerName. Fix: set it in config.yml, or set requests.enabled to false.');
		}
		const loop = new RequestWorkerLoop({
			inbox: deps.transport.inbox,
			outbox: deps.transport.outbox,
			gateway: new DaemonRunGateway(deps.gatewayPorts),
			store: deps.store ?? new FileRequestStore(requestsDirectoryOf(deps)),
			workerName,
			now: deps.now,
			log: deps.log,
		});
		const availability = new AvailabilityPublisher({
			broadcast: deps.transport.registrationBroadcast,
			catalog: deps.catalog,
			workerName,
			version: deps.version,
			now: deps.now,
			log: deps.log,
		});
		return new RequestLoopRunner({
			loop,
			availability,
			pollMs: pollSeconds * 1000,
			log: deps.log,
			fixes: deps.transport.fixes,
		});
	}
}
