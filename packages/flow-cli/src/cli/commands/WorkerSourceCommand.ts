import type { Command } from 'commander';
// normalizeError(...).message keeps the message bare: getErrorMessage() would render
// "[fail] Error: ...", double-prefixing the CLI's own marker.
import { normalizeError } from 'shared-common/utils/getErrorMessage';

// violations-suppress: ts/no-deep-relative no path alias configured for intra-package imports in flow-cli
import { flowConfigDir } from '../../config/FlowConfigDir.js';
// violations-suppress-start: ts/no-deep-relative no path alias configured for intra-package imports in flow-cli
import { BundledPluginsDirectory } from '../../daemon/BundledPluginsDirectory.js';
import { redactNudgeUrl } from '../../daemon/NudgeUrlCheck.js';
import { type WorkerSourceEntry, WorkerSourceRegistry } from '../../daemon/WorkerSourceRegistry';
import { WorkerSourceDeclarations } from './WorkerSourceDeclarations';
import { WorkerSourceOptionCheck } from './WorkerSourceOptionCheck';

// violations-suppress-end: ts/no-deep-relative

/** S1 implementations that ship with flow. */
const BUILT_IN_PROVIDERS = ['built-in:inbound', 'built-in:command', 'built-in:relay'] as const;

function parseMaxWorkers(raw: string): number {
	const value = Number(raw);
	if (!Number.isInteger(value) || value < 1) {
		throw new Error(`--max-workers must be a positive integer, got "${raw}"`);
	}
	return value;
}

/**
 * Reports a command failure and exits non-zero.
 *
 * The message is extracted here rather than inline at each call site: what reaches the
 * user is an authored, actionable sentence from WorkerSourceRegistry ("... is already
 * declared. Remove it first"), and for an unexpected failure the detail such as EACCES
 * is itself what they need to act on.
 */
function fail(err: unknown): never {
	const message = normalizeError(err).message;
	console.error(`[fail] ${message}`);
	process.exit(1);
}

/**
 * Collects the launch details a `built-in:command` entry needs, or nothing when none were given.
 *
 * Returns undefined rather than an empty object so a source declared without them stores no
 * `options` key at all; whether they are required for the chosen provider is the registry's call,
 * which is where the same rule applies to every caller and not just this CLI.
 */
function buildCommandOptions(options: {
	command?: string;
	arg?: string[];
	cwd?: string;
}): { command?: string; args?: string[]; cwd?: string } | undefined {
	const built = {
		...(options.command !== undefined ? { command: options.command } : {}),
		...(options.arg !== undefined && options.arg.length > 0 ? { args: options.arg } : {}),
		...(options.cwd !== undefined ? { cwd: options.cwd } : {}),
	};
	return Object.keys(built).length > 0 ? built : undefined;
}

/** `--option key=value` pairs as an options object; the value is everything after the first "=". */
function parseOptionPairs(pairs: string[] | undefined): Record<string, unknown> {
	const parsed: Record<string, unknown> = {};
	for (const pair of pairs ?? []) {
		const separator = pair.indexOf('=');
		if (separator < 1) {
			throw new Error(`--option must be key=value, got "${pair}"`);
		}
		parsed[pair.slice(0, separator)] = pair.slice(separator + 1);
	}
	return parsed;
}

function parseLabels(raw: string | undefined): string[] {
	if (raw === undefined || raw.trim() === '') {
		return [];
	}
	// Comma-separated on the CLI, a list once stored -- matched as AND (D#7).
	return raw.split(',').map(label => label.trim());
}

/**
 * `flow worker source` -- declares, lists and removes worker sources.
 *
 * Without this the `command` S1 implementation is unreachable: nothing else can put an
 * entry in the registry (D#63).
 */
export function registerWorkerSourceCommand(
	program: Command,
	bundledPlugins: Pick<BundledPluginsDirectory, 'directoryFor' | 'searched'> = new BundledPluginsDirectory(
		import.meta.url
	)
): Command {
	const worker = program.command('worker').description('Run a worker, and manage worker sources');

	// What the `add` pre-action hook found about the option names, printed by the action next to the registry's own warnings.
	let pendingWarnings: string[] = [];

	const source = worker.command('source').description('Declare and inspect the sources that can supply workers');

	source
		.command('add <sourceId>')
		.description('Declare a source of workers and print its registration token')
		.requiredOption(
			'--provider <provider>',
			`S1 implementation (${BUILT_IN_PROVIDERS.join(', ')}, or a plugin ref)`
		)
		.option('--labels <labels>', 'Comma-separated labels every worker from this source inherits', '')
		.option('--max-workers <n>', 'Maximum workers this source may supply', '1')
		// Without these, built-in:command could only be declared by hand-editing
		// worker-sources.json -- which is the unreachability this CLI exists to remove (D#63).
		.option(
			'--command <command>',
			'How built-in:command launches a worker, e.g. "flow worker --source <id> --token <token>"'
		)
		.option(
			'--arg <value>',
			'Argument appended to --command (repeatable)',
			(value: string, previous: string[] = []) => [...previous, value]
		)
		.option('--cwd <path>', 'Directory --command runs in (defaults to the daemon working directory)')
		.option(
			'--plugin <ref>',
			'Worker-type plugin that supplies this source, as <pluginId>.<implName> (needs --plugins-dir unless it is a built-in such as relay.default or ships with flow-cli, such as sandbox.exec; --provider is then a free label)'
		)
		.option(
			'--plugins-dir <path>',
			'Absolute directory containing plugin-<pluginId>/; not needed for a built-in plugin such as relay.default, nor for a plugin shipped with flow-cli (its folder is then used and follows `flow cli update`)'
		)
		.option(
			'--option <key=value>',
			'Option handed to the plugin (repeatable); a sensitive key must be ${ENV_VAR}',
			(value: string, previous: string[] = []) => [...previous, value]
		)
		// Before the action: a plugin loaded from a directory declares the option names it accepts, so a misspelt one is refused
		// here and never stored. Synchronous (no manifest read) unless there is something to check.
		.hook('preAction', (_command, actionCommand) => {
			pendingWarnings = [];
			try {
				const sourceId = String(actionCommand.args[0]);
				const { plugin, pluginsDir, option } = actionCommand.opts<{
					plugin?: string;
					pluginsDir?: string;
					option?: string[];
				}>();
				const names = Object.keys(parseOptionPairs(option));
				if (plugin === undefined || names.length === 0) {
					return undefined;
				}
				// Without --plugins-dir the plugin may come from the folder shipped with flow-cli: check against that one.
				// Neither (a built-in, or a plugin found nowhere): nothing to read; the declaration itself says what is wrong.
				const checkedDir = pluginsDir ?? bundledPlugins.directoryFor(plugin);
				if (checkedDir === undefined) {
					return undefined;
				}
				return WorkerSourceOptionCheck.check(sourceId, plugin, checkedDir, names).then(
					({ refusal, warning }) => {
						if (refusal !== undefined) {
							return fail(new Error(refusal));
						}
						pendingWarnings = warning === undefined ? [] : [warning];
					}
				);
			} catch (err) {
				return fail(err);
			}
		})
		.action(
			(
				sourceId: string,
				options: {
					provider: string;
					labels: string;
					maxWorkers: string;
					command?: string;
					arg?: string[];
					cwd?: string;
					plugin?: string;
					pluginsDir?: string;
					option?: string[];
				}
			) => {
				try {
					const registry = new WorkerSourceRegistry(flowConfigDir(), undefined, bundledPlugins);
					const declaredOptions = { ...buildCommandOptions(options), ...parseOptionPairs(options.option) };
					const { token, sourceToken, entry, warnings } = registry.declare({
						sourceId,
						provider: options.provider,
						labels: parseLabels(options.labels),
						maxWorkers: parseMaxWorkers(options.maxWorkers),
						...(Object.keys(declaredOptions).length > 0 ? { options: declaredOptions } : {}),
						...(options.plugin !== undefined ? { plugin: options.plugin } : {}),
						...(options.pluginsDir !== undefined ? { pluginsDir: options.pluginsDir } : {}),
					});

					console.log(`[ok] Declared worker source '${entry.sourceId}'`);
					console.log(`     provider   : ${entry.provider}`);
					if (entry.plugin !== undefined) {
						console.log(
							`     plugin     : ${entry.plugin} (${entry.pluginsDir === undefined ? 'built-in' : `from ${entry.pluginsDir}`})`
						);
					}
					console.log(`     labels     : ${entry.labels.length > 0 ? entry.labels.join(', ') : '(none)'}`);
					console.log(`     maxWorkers : ${String(entry.maxWorkers)}`);
					for (const warning of [...warnings, ...pendingWarnings]) {
						console.log(`[warn] ${warning}`);
					}
					if (entry.options?.command !== undefined) {
						console.log(`     command    : ${entry.options.command}`);
					}
					console.log('');
					// Shown once by design: only the hashes are stored, so neither can be re-read.
					console.log(`     Worker token (shown once, store it now):`);
					console.log(`     ${token}`);
					console.log(
						`     Pass it to each worker: flow worker --source ${entry.sourceId} --token <worker token>`
					);
					console.log('');
					// Two credentials on purpose: a fake worker absorbs one step, a fake source
					// manufactures capacity across every project, so neither token works in the
					// other role (T-04, T-11).
					console.log(`     Source token (shown once, store it now):`);
					console.log(`     ${sourceToken}`);
					console.log(`     Only a relay registering *as* this source needs it. A worker cannot use it,`);
					console.log(`     and the worker token cannot be used to register as the source.`);
					console.log('');
					console.log(`     Declaring a source does not create a worker. It records how one can be`);
					console.log(`     obtained; a worker only becomes usable once it connects.`);
				} catch (err) {
					fail(err);
				}
			}
		);

	source
		.command('list')
		.description('List declared worker sources')
		.option('--json', 'Output as JSON')
		.option(
			'--validate',
			"Check each entry's backing process (where one was recorded) and show whether it is still alive"
		)
		.action(async (options: { json?: boolean; validate?: boolean }) => {
			try {
				const registry = new WorkerSourceRegistry(flowConfigDir(), undefined, bundledPlugins);
				const entries = registry.list();
				const liveness = options.validate
					? new Map(entries.map(e => [e.sourceId, registry.livenessOf(e)]))
					: undefined;
				const declared = await WorkerSourceDeclarations.read(registry);

				if (options.json) {
					// Stored URLs may hold user info or query credentials (old or self-declared entries): print them redacted.
					const shown = entries.map(entry => ({
						...redactedForListing(entry),
						...declared.describe(entry),
						...(liveness ? { liveness: liveness.get(entry.sourceId) } : {}),
					}));
					console.log(JSON.stringify(shown, null, 2));
					return;
				}
				if (entries.length === 0) {
					console.log(
						'No worker sources declared. Add one with: flow worker source add <id> --provider <provider>'
					);
					return;
				}
				for (const entry of entries) {
					const labels = entry.labels.length > 0 ? entry.labels.join(', ') : '(none)';
					const pluginSuffix = entry.plugin === undefined ? '' : `	plugin=${entry.plugin}`;
					const livenessSuffix = liveness ? `\tliveness=${liveness.get(entry.sourceId)}` : '';
					console.log(
						`${entry.sourceId}\t${entry.provider}\tmax=${String(entry.maxWorkers)}\tlabels=${labels}${pluginSuffix}${livenessSuffix}${declared.suffix(entry)}`
					);
				}
				// Declared is not the same as available: only a live connection proves that.
				console.log('');
				console.log('Declared sources describe intent. Use "flow worker list" to see live workers.');
				if (entries.some(entry => entry.plugin !== undefined)) {
					console.log(
						'guarantees= is what the plugin manifest declares the source can enforce (a step requires it with requires: or profile:); workspaces= the workspace kinds it accepts.'
					);
				}
				if (entries.some(entry => declared.describe(entry).requirementOnly)) {
					console.log(
						'requirement-only: a step is routed to it only when it requires something it guarantees, and its workers do not count against queue.concurrency.'
					);
				}
				if (options.validate) {
					console.log(
						'liveness=dead means the recorded pid is gone and the entry is safe to remove with "flow worker source prune".'
					);
					console.log('liveness=unknown means the entry names a machine/command, not a local pid.');
				}
			} catch (err) {
				fail(err);
			}
		});

	source
		.command('prune')
		.description('Remove declared sources whose recorded pid is no longer running')
		.action(() => {
			try {
				const removed = new WorkerSourceRegistry(flowConfigDir()).pruneDead();
				if (removed.length === 0) {
					console.log('[ok] No dead worker sources found.');
					return;
				}
				console.log(`[ok] Pruned ${String(removed.length)} dead worker source(s): ${removed.join(', ')}`);
			} catch (err) {
				fail(err);
			}
		});

	source
		.command('repair')
		.description(
			'Reset a worker-sources.json that fails to parse (e.g. after a crash mid-write) -- backs up the broken file first'
		)
		.action(() => {
			try {
				const result = new WorkerSourceRegistry(flowConfigDir()).repair();
				if (result === undefined) {
					console.log('[ok] Worker source registry already parses fine -- nothing to repair.');
					return;
				}
				console.log(`[ok] Worker source registry was corrupt -- backed up to '${result.backupPath}'.`);
				console.log(
					'     The registry is now empty. Re-declare any sources you need with "flow worker source add".'
				);
			} catch (err) {
				fail(err);
			}
		});

	source
		.command('remove <sourceId>')
		.description('Remove a declared worker source')
		.action((sourceId: string) => {
			try {
				const registry = new WorkerSourceRegistry(flowConfigDir(), undefined, bundledPlugins);
				const plugin = registry.list().find(entry => entry.sourceId === sourceId)?.plugin;
				const removed = registry.remove(sourceId);
				if (!removed) {
					console.error(`[fail] No worker source declared with id '${sourceId}'`);
					process.exit(1);
				}
				console.log(`[ok] Removed worker source '${sourceId}'`);
				if (plugin !== undefined) {
					// The plugin instance lives in the daemon process, which this command cannot reach.
					console.log(
						`     A running daemon disposes the instance of plugin '${plugin}' at its next daemon contact or stop.`
					);
				}
			} catch (err) {
				fail(err);
			}
		});

	// Returned so `flow worker start` can be attached to the same group.
	return worker;
}

/** The entry as `list --json` prints it: both places a nudgeUrl can be stored, redacted. */
function redactedForListing(entry: WorkerSourceEntry): WorkerSourceEntry {
	const optionsUrl: unknown = entry.options?.['nudgeUrl'];
	return {
		...entry,
		...(entry.nudgeUrl === undefined ? {} : { nudgeUrl: redactNudgeUrl(entry.nudgeUrl) }),
		...(entry.options !== undefined && typeof optionsUrl === 'string'
			? { options: { ...entry.options, nudgeUrl: redactNudgeUrl(optionsUrl) } }
			: {}),
	};
}
