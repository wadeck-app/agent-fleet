import type { FlowPlugin } from '../config/FlowPlugin.js';
import { REQUEST_TRANSPORT_POINT, type RequestTransport, readRequestTransportDeps } from '../requests/RequestTransport.js';
import { CarrierCli, CARRIER_FIXES } from './CarrierCli.js';
import { DistributePeerOnlineState } from './DistributePeerOnlineState.js';
import { DistributeRegistrationBroadcast } from './DistributeRegistrationBroadcast.js';
import { DistributeRequestInbox } from './DistributeRequestInbox.js';
import { DistributeResultOutbox } from './DistributeResultOutbox.js';

/** The `distribute` extension of the point `request-transport`: everything travels through the carrier program. */
export const distributeRequestTransportPlugin: FlowPlugin<RequestTransport> = {
	extensions: [
		{
			extensionPoint: REQUEST_TRANSPORT_POINT,
			create: options => {
				const deps = readRequestTransportDeps(options);
				const carrier = new CarrierCli(deps.processRunner);
				return Promise.resolve({
					inbox: new DistributeRequestInbox(carrier, deps.log),
					outbox: new DistributeResultOutbox(carrier, deps.log),
					onlineState: new DistributePeerOnlineState(carrier),
					registrationBroadcast: new DistributeRegistrationBroadcast(carrier, deps.announcementStore, deps.log, deps.now),
					fixes: CARRIER_FIXES,
					// Every call starts its own process: nothing is held.
					dispose: () => Promise.resolve(),
				});
			},
		},
	],
};
