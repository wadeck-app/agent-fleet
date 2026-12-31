import type { ProcessRunner } from '#cli/commands/NodeProcessRunner.js';

import type { FlowPluginInstance } from '../config/FlowPlugin.js';
import type { AnnouncementStateStore } from './AnnouncementStateStore.js';
import type { PeerOnlineState } from './PeerOnlineState.js';
import type { RegistrationBroadcast } from './RegistrationBroadcast.js';
import type { RequestInbox } from './RequestInbox.js';
import type { RequestLog } from './RequestWorkerLoop.js';
import type { ResultOutbox } from './ResultOutbox.js';

/** The extension point flow owns for exchanging requests, results and registrations with other machines. */
export const REQUEST_TRANSPORT_POINT = 'request-transport';

/** Contract of the point `request-transport`. */
export interface RequestTransport extends FlowPluginInstance {
	inbox: RequestInbox;
	outbox: ResultOutbox;
	onlineState: PeerOnlineState;
	registrationBroadcast: RegistrationBroadcast;
	/** What to check when a cycle of the request loop, or the publication of the registration, fails. */
	fixes: RequestTransportFixes;
}

export interface RequestTransportFixes {
	cycle: string;
	publication: string;
}

/** What the `create` of a `request-transport` extension receives. A transport that starts nothing ignores `processRunner`. */
export interface RequestTransportDeps {
	processRunner: ProcessRunner;
	log: RequestLog;
	now: () => Date;
	/** Remembers what the registration broadcast already proposed. */
	announcementStore: AnnouncementStateStore;
	/** `requests.workerName`: the name of this machine, when set. */
	workerName: string | undefined;
}

function hasFunctions(value: unknown, names: readonly string[]): boolean {
	return typeof value === 'object' && value !== null && names.every(name => typeof Reflect.get(value, name) === 'function');
}

function isRequestTransportDeps(value: object): value is RequestTransportDeps {
	const workerName: unknown = Reflect.get(value, 'workerName');
	return (
		hasFunctions(value, ['log', 'now']) &&
		hasFunctions(Reflect.get(value, 'processRunner'), ['run']) &&
		hasFunctions(Reflect.get(value, 'announcementStore'), ['load', 'save', 'clear']) &&
		(workerName === undefined || typeof workerName === 'string')
	);
}

/** @throws Error when the options of `create` are not the dependencies of the point: a wiring mistake in flow. */
export function readRequestTransportDeps(options: Record<string, unknown>): RequestTransportDeps {
	if (!isRequestTransportDeps(options)) {
		throw new Error(`A ${REQUEST_TRANSPORT_POINT} extension was built without its dependencies. This is a bug in flow: please report it.`);
	}
	return options;
}

/** Whether an instance built by an extension honours the contract of the point. */
export function isRequestTransport(value: FlowPluginInstance): value is RequestTransport {
	return (
		hasFunctions(value, ['dispose']) &&
		hasFunctions(Reflect.get(value, 'inbox'), ['next', 'ack']) &&
		hasFunctions(Reflect.get(value, 'outbox'), ['send']) &&
		hasFunctions(Reflect.get(value, 'onlineState'), ['peers']) &&
		hasFunctions(Reflect.get(value, 'registrationBroadcast'), ['send', 'withdraw']) &&
		typeof Reflect.get(value, 'fixes') === 'object'
	);
}
