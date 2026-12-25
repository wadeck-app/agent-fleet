import * as path from 'node:path';

import type { FlowConfig } from '../config/FlowConfig.js';
import type { ProcessRunner } from '../cli/commands/NodeProcessRunner.js';
import { DaemonRunGateway, type DaemonRunGatewayPorts } from '../requests/DaemonRunGateway.js';
import { FileRequestStore } from '../requests/FileRequestStore.js';
import type { RequestStore } from '../requests/RequestStore.js';
import { MachineCli } from '../requests/MachineCli.js';
import { MachineRequestInbox } from '../requests/MachineRequestInbox.js';
import { MachineResultOutbox } from '../requests/MachineResultOutbox.js';
import { RequestLoopRunner } from '../requests/RequestLoopRunner.js';
import { type RequestLog, RequestWorkerLoop } from '../requests/RequestWorkerLoop.js';

export interface DaemonRequestLoopDeps {
	/** `config.requests`, already validated and enabled. */
	settings: FlowConfig['requests'];
	/** The flow config directory: the default store lives in `<configDir>/requests`. */
	configDir: string;
	/** Starts the `machine` program (the real NodeProcessRunner in the daemon). */
	processRunner: ProcessRunner;
	gatewayPorts: DaemonRunGatewayPorts;
	now: () => Date;
	log: RequestLog;
	/** Tests only: replaces the file store under the config directory. */
	store?: RequestStore;
}

/** Assembles the request loop of the daemon from its settings and ports. Not started: the caller starts it. */
export class DaemonRequestLoopFactory {
	/** @throws Error when the settings are not enabled with a worker name: the config loader refuses that, this guards other callers. */
	static create(deps: DaemonRequestLoopDeps): RequestLoopRunner {
		const { enabled, workerName, pollSeconds, storeDir } = deps.settings;
		if (!enabled || workerName === undefined) {
			throw new Error('The request loop was asked for without requests.enabled and requests.workerName. Fix: set both in config.yml.');
		}
		const machine = new MachineCli(deps.processRunner);
		const loop = new RequestWorkerLoop({
			inbox: new MachineRequestInbox(machine, deps.log),
			outbox: new MachineResultOutbox(machine, deps.log),
			gateway: new DaemonRunGateway(deps.gatewayPorts),
			store: deps.store ?? new FileRequestStore(storeDir ?? path.join(deps.configDir, 'requests')),
			workerName,
			now: deps.now,
			log: deps.log,
		});
		return new RequestLoopRunner({ loop, pollMs: pollSeconds * 1000, log: deps.log });
	}
}
