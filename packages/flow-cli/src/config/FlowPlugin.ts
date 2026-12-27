/** What a plugin factory builds. `dispose` releases whatever the instance holds; the owner calls it once. */
export interface FlowPluginInstance {
	dispose: () => Promise<void>;
}

/** One implementation a plugin puts in one extension point (slot). */
export interface FlowPluginExtension<TInstance extends FlowPluginInstance = FlowPluginInstance> {
	/** Extension point the instances serve (e.g. "worker-type"). */
	extensionPoint: string;
	/** Builds one instance from the options of the configured implementation. */
	create: (options: Record<string, unknown>) => Promise<TInstance>;
}

/**
 * Contract of a plugin registered in the plugin registry (see PluginRegistry). Flow's own: it is copied from the
 * design of queue's relay plugins but, unlike them, has a lifecycle -- an async factory returning an instance with
 * `dispose`. A plugin is one cohesive feature providing extensions to one or several extension points, at most one
 * extension per point. The contract lives here, the registry and the module loader are generic over it.
 */
export interface FlowPlugin<TInstance extends FlowPluginInstance = FlowPluginInstance> {
	extensions: readonly FlowPluginExtension<TInstance>[];
}

export const FLOW_PLUGIN_SHAPE =
	'{ extensions: [{ extensionPoint: string, create: function }, ...] } (non-empty, at most one extension per extensionPoint)';

function isExtension(value: unknown): boolean {
	if (typeof value !== 'object' || value === null) {
		return false;
	}
	const candidate = value as Partial<FlowPluginExtension>;
	return (
		typeof candidate.extensionPoint === 'string' &&
		candidate.extensionPoint !== '' &&
		typeof candidate.create === 'function'
	);
}

export function isFlowPlugin(value: unknown): value is FlowPlugin {
	if (typeof value !== 'object' || value === null) {
		return false;
	}
	const { extensions } = value as { extensions?: unknown };
	if (!Array.isArray(extensions) || extensions.length === 0 || !extensions.every(isExtension)) {
		return false;
	}
	const points = (extensions as FlowPluginExtension[]).map(extension => extension.extensionPoint);
	return new Set(points).size === points.length;
}

/**
 * Actionable detail for a value that is not a valid plugin, or undefined when there is nothing specific to add.
 * Today it recognizes the single-extension shape ({ extensionPoint, create } at the top level) that predates `extensions`.
 */
export function describeInvalidFlowPlugin(value: unknown): string | undefined {
	if (typeof value !== 'object' || value === null) {
		return undefined;
	}
	const candidate = value as { extensions?: unknown; extensionPoint?: unknown; create?: unknown };
	if (candidate.extensions === undefined && 'extensionPoint' in candidate && 'create' in candidate) {
		return 'This is the old plugin shape: move extensionPoint/create into extensions: [{ extensionPoint, create }].';
	}
	if (Array.isArray(candidate.extensions)) {
		const points = candidate.extensions
			.filter(isExtension)
			.map(extension => (extension as FlowPluginExtension).extensionPoint);
		const duplicated = points.filter((point, index) => points.indexOf(point) !== index);
		if (duplicated.length > 0) {
			return `A plugin may provide only one extension per extension point, but "${[...new Set(duplicated)].join('", "')}" is provided more than once.`;
		}
	}
	return undefined;
}

/** The extension the plugin provides for `extensionPoint`, or undefined when it does not serve that point. */
export function findExtension<TInstance extends FlowPluginInstance>(
	plugin: FlowPlugin<TInstance>,
	extensionPoint: string
): FlowPluginExtension<TInstance> | undefined {
	return plugin.extensions.find(extension => extension.extensionPoint === extensionPoint);
}

/** The extension points the plugin serves, in declaration order. */
export function extensionPointsOf(plugin: FlowPlugin): string[] {
	return plugin.extensions.map(extension => extension.extensionPoint);
}
