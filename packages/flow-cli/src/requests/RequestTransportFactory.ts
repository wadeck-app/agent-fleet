import { getBuiltinPlugin, registerBuiltinPlugin } from '../config/BuiltinPluginRegistry.js';
import type { RequestTransportName } from '../config/FlowConfig.js';
import { findExtension } from '../config/FlowPlugin.js';
import { DISTRIBUTE_PLUGIN_REF, registerDistributeTransport } from '../distribute/RegisterDistributeTransport.js';
import { localRequestTransportPlugin } from './LocalRequestTransport.js';
import { REQUEST_TRANSPORT_POINT, type RequestTransport, type RequestTransportDeps, isRequestTransport } from './RequestTransport.js';

/** The plugin reference behind each value of `requests.transport`. */
const REFERENCES: Record<RequestTransportName, string> = {
	local: 'plugins.local.default',
	distribute: DISTRIBUTE_PLUGIN_REF,
};

/** The built-in request transports, held by the plugin host (BuiltinPluginRegistry): this class stores nothing itself. */
export class RequestTransportFactory {
	/** Builds the configured extension of `request-transport`. The caller owns the instance and calls `dispose` once. */
	static async open(name: RequestTransportName, deps: RequestTransportDeps): Promise<RequestTransport> {
		registerBuiltinPlugin(REFERENCES.local, localRequestTransportPlugin);
		registerDistributeTransport();
		const plugin = getBuiltinPlugin(REFERENCES[name]);
		const extension = plugin === undefined ? undefined : findExtension(plugin, REQUEST_TRANSPORT_POINT);
		const instance = await extension?.create({ ...deps });
		if (instance === undefined || !isRequestTransport(instance)) {
			throw new Error(
				`No ${REQUEST_TRANSPORT_POINT} extension for requests.transport "${String(name)}". Fix: set requests.transport in config.yml to one of ${Object.keys(REFERENCES).join(', ')}.`
			);
		}
		return instance;
	}
}
