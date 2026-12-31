import { registerBuiltinPlugin } from '../config/BuiltinPluginRegistry.js';
import { distributeRequestTransportPlugin } from './DistributeRequestTransport.js';

/** The reference the distribute plugin is registered under in the plugin host. */
export const DISTRIBUTE_PLUGIN_REF = 'plugins.distribute.default';

/** Statically referenced, so the single-file bundle contains the plugin. Idempotent. */
export function registerDistributeTransport(): void {
	registerBuiltinPlugin(DISTRIBUTE_PLUGIN_REF, distributeRequestTransportPlugin);
}
