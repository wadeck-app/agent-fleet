// Static import, not createRequire: esbuild only traces literal specifiers, so a dynamic require
// stayed a runtime lookup and the standalone bundle -- which has no node_modules -- could not
// resolve it, crashing the daemon of any project that declares plugins.
import extensionPointsRegistry from 'extension-points/extension-points.json';
import { RequirementSyntax } from 'flow-engine';
import { readFileSync } from 'node:fs';
import { access } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { isAbsolute, join, relative, resolve } from 'node:path';

import { BUILTIN_PLUGIN_MANIFESTS } from './BuiltinPlugins';
import { ModuleImporter } from './ModuleImporter';
import { OptionNameList } from './OptionNameList';
import { WorkspaceKindList } from './WorkspaceKindList';

interface ExtensionPointVersion {
	version: number;
	status: string;
}

interface ExtensionPointEntry {
	id: string;
	versions: ExtensionPointVersion[];
}

interface ExtensionPointsRegistry {
	extensionPoints: ExtensionPointEntry[];
}

interface PluginImplementation {
	version?: number;
	provider?: (options: unknown) => unknown;
	entrypoint?: string;
	export?: string;
	guarantees?: unknown;
	workspaces?: unknown;
	options?: unknown;
	/** Dead metadata: read only to warn that it is not applied. */
	sensitiveFields?: unknown;
}

interface PluginManifest {
	pluginId: string;
	manifestVersion: string;
	implementations: Record<string, Record<string, PluginImplementation>>;
}

interface PluginLoaderOptions {
	pluginPackagesDir?: string;
	registryPath?: string;
	/** Receives load-time warnings. Defaults to stderr: a manifest declaration that is ignored must never be silent. */
	warn?: (message: string) => void;
}

function loadRegistry(registryPath: string): ExtensionPointsRegistry {
	try {
		const content = readFileSync(registryPath, 'utf8');
		return JSON.parse(content) as ExtensionPointsRegistry;
	} catch {
		throw new Error(`Failed to load extension-points registry from "${registryPath}"`);
	}
}

// Scoped to flow-cli's own node_modules regardless of user's CWD
const _require = createRequire(import.meta.url);

function parseTypeRef(typeRef: string): { pluginId: string; implName: string } {
	// Format: plugins.<pluginId>.<implName>
	const match = typeRef.match(/^plugins\.([^.]+)\.([^.]+)$/);
	if (!match) {
		throw new Error(`Invalid plugin type reference "${typeRef}". Expected format: plugins.<pluginId>.<implName>`);
	}
	return { pluginId: match[1]!, implName: match[2]! };
}

export class PluginLoader {
	private pluginPackagesDir: string | undefined;
	private registryPath: string | undefined;
	private registryCache: ExtensionPointsRegistry | null = null;
	private readonly warn: (message: string) => void;
	private readonly sensitiveFieldsWarned = new Set<string>();

	constructor(options: PluginLoaderOptions = {}) {
		this.warn =
			options.warn ??
			(message => {
				process.stderr.write(`[flow] warning: ${message}\n`);
			});
		this.pluginPackagesDir = options.pluginPackagesDir;
		// registryPath is optional -- when absent, registry is loaded via require() which works
		// both in dev (normal node_modules) and in bundled mode (inlined by esbuild).
		this.registryPath = options.registryPath;
	}

	/**
	 * The static `guarantees` a plugin implementation declares in its manifest (worker-type only), read WITHOUT calling
	 * its provider: nothing of the plugin runs. An implementation that declares none yields an empty list.
	 *
	 * @throws when the manifest or the implementation cannot be found, or the declaration is not a list of valid
	 *         `key=value` / keyword entries.
	 */
	async readDeclaredGuarantees(typeRef: string, extensionPoint: string, pluginsDir?: string): Promise<string[]> {
		const { impl } = await this.findImplementation(typeRef, extensionPoint, pluginsDir);
		return RequirementSyntax.normalise(impl.guarantees, `Plugin ${typeRef}: manifest guarantees`);
	}

	/**
	 * The static `workspaces` a plugin implementation declares in its manifest (worker-type only): the workspace provider
	 * kinds its workers accept, read WITHOUT calling its provider. Undefined: no restriction.
	 *
	 * @throws when the manifest or the implementation cannot be found, or the declaration is not a non-empty list of
	 *         known workspace kinds (the message lists them).
	 */
	async readDeclaredWorkspaces(
		typeRef: string,
		extensionPoint: string,
		pluginsDir?: string
	): Promise<string[] | undefined> {
		const { impl } = await this.findImplementation(typeRef, extensionPoint, pluginsDir);
		return WorkspaceKindList.normalise(impl.workspaces, `Plugin ${typeRef}: manifest workspaces`);
	}

	/**
	 * The static `options` a plugin implementation declares in its manifest (worker-type only): the names of the options a
	 * source of it accepts, read WITHOUT calling its provider. Undefined: not declared, names are not checked.
	 *
	 * @throws when the manifest or the implementation cannot be found, or the declaration is not a list of option names.
	 */
	async readDeclaredOptions(
		typeRef: string,
		extensionPoint: string,
		pluginsDir?: string
	): Promise<string[] | undefined> {
		const { impl } = await this.findImplementation(typeRef, extensionPoint, pluginsDir);
		return OptionNameList.normalise(impl.options, `Plugin ${typeRef}: manifest options`);
	}

	private async findImplementation(
		typeRef: string,
		extensionPoint: string,
		pluginsDir?: string
	): Promise<{ pluginId: string; implName: string; impl: PluginImplementation }> {
		const { pluginId, implName } = parseTypeRef(typeRef);

		const manifest = await this.loadManifest(pluginId, pluginsDir);

		// PLUGIN-002 runtime enforcement: pluginId must match
		if (manifest.pluginId !== pluginId) {
			throw new Error(
				`Plugin manifest pluginId mismatch: manifest declares "${manifest.pluginId}" but expected "${pluginId}"`
			);
		}

		// Look up the implementation
		const extPointImpls = manifest.implementations[extensionPoint];
		if (!extPointImpls) {
			throw new Error(
				`Plugin "${pluginId}" does not provide any implementation for extension point "${extensionPoint}"`
			);
		}

		const impl = extPointImpls[implName];
		if (!impl) {
			throw new Error(
				`Plugin "${pluginId}" does not provide implementation "${implName}" for extension point "${extensionPoint}"`
			);
		}

		// Version is required - absent = hard error (spec: version field is required)
		if (impl.version === undefined) {
			throw new Error(
				`Plugin "${pluginId}" implementation "${implName}" for extension point "${extensionPoint}" is missing the required "version" field`
			);
		}
		this.assertVersionSupported(extensionPoint, impl.version);
		this.warnIfSensitiveFieldsDeclared(pluginId, implName, impl);
		return { pluginId, implName, impl };
	}

	// Once per plugin id and loader: the declaration changes nothing, so repeating the warning only adds noise.
	private warnIfSensitiveFieldsDeclared(pluginId: string, implName: string, impl: PluginImplementation): void {
		if (impl.sensitiveFields === undefined || this.sensitiveFieldsWarned.has(pluginId)) {
			return;
		}
		this.sensitiveFieldsWarned.add(pluginId);
		this.warn(
			`plugin "${pluginId}" (implementation "${implName}") declares "sensitiveFields" in its manifest, but that field is NOT applied: ` +
				`only flow's built-in list of sensitive option names is enforced, so a literal secret under any other name is accepted. ` +
				`Remove "sensitiveFields" from the manifest and have users pass every secret option as \${ENV_VAR}. ` +
				`If a name should be refused as a literal, it must be added to SENSITIVE_FIELDS in packages/extension-points/src/sensitiveFields.ts.`
		);
	}

	async loadProvider(
		typeRef: string,
		extensionPoint: string,
		options: Record<string, unknown>,
		pluginsDir?: string
	): Promise<unknown> {
		const { pluginId, implName, impl } = await this.findImplementation(typeRef, extensionPoint, pluginsDir);

		// TS manifest path: provider factory
		if (impl.provider) {
			return impl.provider(options);
		}

		// JSON manifest path: entrypoint + export
		if (impl.entrypoint !== undefined) {
			const pluginDir = await this.resolvePluginDir(pluginId, pluginsDir);
			const resolvedEntrypoint = resolve(pluginDir, impl.entrypoint);
			const rel = relative(pluginDir, resolvedEntrypoint);
			if (rel.startsWith('..') || resolve(rel) === rel) {
				throw new Error(
					`Plugin "${pluginId}" entrypoint "${impl.entrypoint}" traverses outside the package root`
				);
			}
			const exists = await access(resolvedEntrypoint)
				.then(() => true)
				.catch(() => false);
			if (!exists) {
				throw new Error(`Plugin "${pluginId}" entrypoint file "${resolvedEntrypoint}" does not exist`);
			}
			const exportName = impl.export;
			if (!exportName) {
				throw new Error(`Plugin "${pluginId}" JSON manifest has "entrypoint" but no "export" field`);
			}
			const mod = await ModuleImporter.importFile(resolvedEntrypoint);
			const factory = mod[exportName];
			if (typeof factory !== 'function') {
				throw new Error(`Plugin "${pluginId}" entrypoint does not export "${exportName}" as a function`);
			}
			return factory(options);
		}

		throw new Error(
			`Plugin "${pluginId}" implementation "${implName}" has no provider factory or entrypoint/export`
		);
	}

	private async loadManifest(pluginId: string, pluginsDir?: string): Promise<PluginManifest> {
		// Built-ins first, unless the caller named a directory -- naming one means "use that copy".
		// This is what lets the published single-file bundle load plugins at all: it has no
		// node_modules, and a plugin's entry point imports TypeScript that plain node cannot read.
		if (pluginsDir === undefined && this.pluginPackagesDir === undefined) {
			const builtin = BUILTIN_PLUGIN_MANIFESTS[pluginId];
			if (builtin !== undefined) {
				return builtin;
			}
		}

		const pluginDir = await this.resolvePluginDir(pluginId, pluginsDir);
		const jsManifestPath = join(pluginDir, 'plugin.config.js');
		const jsonManifestPath = join(pluginDir, 'plugin.manifest.json');

		const hasJsManifest = await access(jsManifestPath)
			.then(() => true)
			.catch(() => false);

		if (hasJsManifest) {
			// resolve(): a relative pluginPackagesDir was always read against the cwd by pathToFileURL
			const mod = await ModuleImporter.importFile(resolve(jsManifestPath));
			const manifest = (mod['manifest'] ?? mod['default']) as PluginManifest | undefined;
			if (!manifest || typeof manifest !== 'object') {
				throw new Error(
					`Plugin "${pluginId}" manifest at "${jsManifestPath}" did not export a "manifest" object`
				);
			}
			return manifest;
		}

		const hasJsonManifest = await access(jsonManifestPath)
			.then(() => true)
			.catch(() => false);

		if (hasJsonManifest) {
			const content = readFileSync(jsonManifestPath, 'utf8');
			return JSON.parse(content) as PluginManifest;
		}

		throw new Error(
			`No manifest found for plugin "${pluginId}". Expected "${jsManifestPath}" or "${jsonManifestPath}"`
		);
	}

	private async resolvePluginDir(pluginId: string, pluginsDir?: string): Promise<string> {
		// L2: explicit pluginsDir override - must be absolute
		if (pluginsDir !== undefined) {
			if (!isAbsolute(pluginsDir)) {
				throw new Error(`pluginsDir must be an absolute path, got: "${pluginsDir}"`);
			}
			return join(pluginsDir, `plugin-${pluginId}`);
		}

		// Test/explicit override via constructor
		if (this.pluginPackagesDir !== undefined) {
			return join(this.pluginPackagesDir, `plugin-${pluginId}`);
		}

		// L1: npm resolution - scoped to flow-cli's own node_modules
		try {
			const manifestExportPath = _require.resolve(`plugin-${pluginId}/plugin.config`);
			// manifestExportPath is the plugin.config.js file; its directory is the plugin root
			return join(manifestExportPath, '..');
		} catch {
			throw new Error(
				`No manifest found for plugin "${pluginId}". ` +
					`Ensure "plugin-${pluginId}" is installed as a dependency of flow-cli.`
			);
		}
	}

	private assertVersionSupported(extensionPoint: string, version: number): void {
		if (!this.registryCache) {
			if (this.registryPath) {
				this.registryCache = loadRegistry(this.registryPath);
			} else {
				this.registryCache = extensionPointsRegistry as ExtensionPointsRegistry;
			}
		}
		const registry = this.registryCache;
		const epEntry = registry.extensionPoints.find(ep => ep.id === extensionPoint);
		if (!epEntry) {
			throw new Error(`Extension point "${extensionPoint}" is not registered in extension-points.json`);
		}

		const supported = epEntry.versions.map(v => v.version);
		if (!supported.includes(version)) {
			throw new Error(
				`Version ${version} for extension point "${extensionPoint}" is not supported. Supported: [${supported.join(', ')}]`
			);
		}
	}
}
