import type { FlowPlugin } from '../config/FlowPlugin.js';
import type { PeerState } from './PeerOnlineState.js';
import { REQUEST_TRANSPORT_POINT, type RequestTransport, readRequestTransportDeps } from './RequestTransport.js';

const NO_NETWORK =
	'requests.transport is local: nothing can be sent to or acknowledged on another machine. Fix: add the line "  transport: distribute" under "requests:" in config.yml.';

/** The transport of a machine that works alone: never starts a process, has no inbox and announces nothing. */
function createLocalRequestTransport(workerName: string | undefined): RequestTransport {
	const peers: PeerState[] = workerName === undefined ? [] : [{ name: workerName, online: true }];
	return {
		inbox: {
			next: () => Promise.resolve([]),
			ack: () => Promise.reject(new Error(NO_NETWORK)),
		},
		// A result left over from a networked run must not be dropped silently.
		outbox: { send: () => Promise.reject(new Error(NO_NETWORK)) },
		onlineState: { peers: () => Promise.resolve(peers) },
		// There is nobody to announce to: complete at once.
		fixes: {
			cycle: 'check that the request store is readable',
			publication: 'check the daemon log',
		},
		registrationBroadcast: {
			send: () => Promise.resolve({ complete: true }),
			withdraw: () => Promise.resolve(),
		},
		dispose: () => Promise.resolve(),
	};
}

/** The default `local` extension of the point `request-transport`. */
export const localRequestTransportPlugin: FlowPlugin<RequestTransport> = {
	extensions: [
		{
			extensionPoint: REQUEST_TRANSPORT_POINT,
			create: options => Promise.resolve(createLocalRequestTransport(readRequestTransportDeps(options).workerName)),
		},
	],
};
