import { ProjectIdentity } from 'flow-core';

import { SourceOptionNames, type UnknownOption } from './SourceOptionNames.js';
import type { WorkerSourceEntry } from './WorkerSourceRegistry.js';

interface Read {
	/** What the declaration was read from: another plugin, directory or set of option names for the same source means read again. */
	key: string;
	declared: string[];
	/** The workspace kinds the source accepts; undefined: no restriction. */
	workspaces: string[] | undefined;
	/** The option names the manifest accepts; undefined: not declared, names are not checked. */
	options: string[] | undefined;
}

/**
 * The guarantees the declared worker sources MAY provide, from the static declaration of their plugin manifests.
 *
 * It answers two questions the router cannot, because they are about workers that do not exist yet: which requirements
 * can a flow name at all, and which source to ask for a worker when a step waits for one. Who actually guarantees what
 * at routing time is the BUILT instance (see `WorkerTypeInstances.guaranteesOf`), a subset of this.
 *
 * Reading a manifest is asynchronous, routing is not: {@link refresh} reads the declarations (once per source and
 * plugin, retried while it fails), and the other methods answer from what was read. A source never read is reported by
 * {@link unread}, so a caller can tell "nobody provides it" from "not known yet".
 */
export class DeclaredGuarantees {
	private readonly read = new Map<string, Read>();

	/**
	 * @param sources the declared worker sources
	 * @param reader reads the static declaration of one source's plugin (`WorkerTypeInstances.declaredGuarantees`, and
	 *        `declaredWorkspaces` for the workspace kinds it accepts: a reader without it declares no restriction)
	 * @param log told, with the fix, of each source whose declaration cannot be read
	 * @param identity which project ids are the same project: a \`projects\` option may name a former id
	 */
	constructor(
		private readonly sources: { list(): WorkerSourceEntry[] },
		private readonly reader: {
			declaredGuarantees(entry: WorkerSourceEntry): Promise<string[]>;
			declaredWorkspaces?(entry: WorkerSourceEntry): Promise<string[] | undefined>;
			/** The option names the source accepts (`options` of the manifest); a reader without it checks no names. */
			declaredOptions?(entry: WorkerSourceEntry): Promise<string[] | undefined>;
		},
		private readonly log: (message: string) => void,
		private readonly identity: ProjectIdentity = ProjectIdentity.fromEnv(process.env)
	) {}

	/** Reads the declarations not read yet. Never throws: a source that cannot be read is logged and stays {@link unread}. */
	async refresh(): Promise<void> {
		await Promise.all(
			this.pluginSources().map(async entry => {
				const key = keyOf(entry);
				if (this.read.get(entry.sourceId)?.key === key) {
					return;
				}
				try {
					// All or none: a source whose workspace kinds cannot be read must not look unrestricted.
					const declared = await this.reader.declaredGuarantees(entry);
					const workspaces = await this.reader.declaredWorkspaces?.(entry);
					const options = await this.reader.declaredOptions?.(entry);
					this.read.set(entry.sourceId, { key, declared, workspaces, options });
					// Once per read (the key holds the option names). Routing does not change, but the entry is not silent.
					if (options !== undefined) {
						const unknown = SourceOptionNames.unknown(optionNamesOf(entry), options);
						if (unknown.length > 0) {
							this.log(unknownOptionsMessage(entry.sourceId, unknown, options));
						}
					}
				} catch (err) {
					this.read.delete(entry.sourceId);
					this.log(
						`${(err as Error).message} Requirements this source could provide are unknown until it is fixed.`
					);
				}
			})
		);
	}

	/** Every entry some declared source may provide, each once, sorted. */
	entries(): string[] {
		return [...new Set(this.currentReads().flatMap(({ read }) => read.declared))].sort();
	}

	/** The declared sources that may provide this entry. */
	providersOf(entry: string): string[] {
		return this.currentReads()
			.filter(({ read }) => read.declared.includes(entry))
			.map(({ sourceId }) => sourceId);
	}

	/** The declared sources that may provide EVERY entry (a step runs on one worker, so one source has to vouch for all of them). */
	providersOfAll(required: readonly string[]): string[] {
		return this.shortfalls(required)
			.filter(({ missing }) => missing.length === 0)
			.map(({ sourceId }) => sourceId);
	}

	/**
	 * The sources that may provide EVERY entry, split by whether they serve a project: `serving` when the source declares no
	 * projects restriction or lists the project, `elsewhere` when it lists only other projects. Without a project id a source is
	 * `serving` only if no declared source at all restricts its projects (nothing can then be told about the run, so
	 * "serves everything" must hold for the whole machine).
	 */
	providersOfAllForProject(
		required: readonly string[],
		projectId: string | undefined
	): { serving: string[]; elsewhere: string[] } {
		const providers = this.providersOfAll(required);
		const restricted = new Map(this.pluginSources().map(entry => [entry.sourceId, declaredProjects(entry)]));
		const machineRestricted = [...restricted.values()].some(projects => projects !== undefined);
		const serves = (sourceId: string): boolean => {
			const projects = restricted.get(sourceId);
			if (projectId === undefined) {
				return !machineRestricted;
			}
			return projects === undefined || this.servesProject(sourceId, projects, projectId);
		};
		return {
			serving: providers.filter(serves),
			elsewhere: providers.filter(sourceId => !serves(sourceId)),
		};
	}

	// An unreadable registry cannot tell whether a listed id is a former one: the source counts as serving, so a model step
	// stays confined (it waits or is refused) instead of running unconfined.
	private servesProject(sourceId: string, projects: readonly string[], projectId: string): boolean {
		try {
			return this.identity.includes(projects, projectId);
		} catch (err) {
			this.log(
				`worker source "${sourceId}": cannot tell whether it serves project ${projectId}, so it is treated as serving it: ${(err as Error).message}`
			);
			return true;
		}
	}

	/** What each declared source lacks of the set, the ones lacking the least first (then by id): for a failure message. */
	shortfalls(required: readonly string[]): { sourceId: string; missing: string[] }[] {
		return this.currentReads()
			.map(({ sourceId, read }) => ({
				sourceId,
				missing: required.filter(entry => !read.declared.includes(entry)),
			}))
			.sort((a, b) => a.missing.length - b.missing.length || a.sourceId.localeCompare(b.sourceId));
	}

	/**
	 * What the manifest of one declared source guarantees, sorted. Undefined when it is not known (not a plugin source, not
	 * declared, not read yet, or unreadable): never an empty list, which means "this plugin declares none".
	 */
	guaranteesOf(sourceId: string): string[] | undefined {
		const declared = this.currentReads().find(read => read.sourceId === sourceId)?.read.declared;
		return declared === undefined ? undefined : [...declared].sort();
	}

	/** The workspace kinds the declared source accepts, from its manifest; undefined: no restriction (or the source is not known). */
	workspacesOf(sourceId: string): string[] | undefined {
		return this.currentReads().find(read => read.sourceId === sourceId)?.read.workspaces;
	}

	/**
	 * Whether the source may serve a run whose workspace is of this kind. A source without a restriction accepts any
	 * kind; a restricted one never accepts a kind that is unknown (undefined), nor one it does not list.
	 */
	acceptsWorkspace(sourceId: string, kind: string | undefined): boolean {
		const accepted = this.workspacesOf(sourceId);
		return accepted === undefined || (kind !== undefined && accepted.includes(kind));
	}

	/**
	 * The option names stored with the source that its manifest does not declare (`options`), each with the nearest accepted
	 * names. Empty when the manifest declares none (nothing is checked) or the source is not known.
	 */
	unknownOptionsOf(sourceId: string): UnknownOption[] {
		const current = this.currentReads().find(read => read.sourceId === sourceId);
		const entry = this.pluginSources().find(candidate => candidate.sourceId === sourceId);
		if (current?.read.options === undefined || entry === undefined) {
			return [];
		}
		return SourceOptionNames.unknown(optionNamesOf(entry), current.read.options);
	}

	/** The projects a declared source serves, from its `projects` option; undefined: it declares none (serves every project). */
	projectsOf(sourceId: string): string[] | undefined {
		const entry = this.pluginSources().find(candidate => candidate.sourceId === sourceId);
		return entry === undefined ? undefined : declaredProjects(entry);
	}

	/** The plugin sources whose declaration is not known (not read yet, or unreadable). */
	unread(): string[] {
		const known = new Set(this.currentReads().map(({ sourceId }) => sourceId));
		return this.pluginSources()
			.map(entry => entry.sourceId)
			.filter(sourceId => !known.has(sourceId));
	}

	private pluginSources(): WorkerSourceEntry[] {
		return this.sources.list().filter(entry => entry.plugin !== undefined);
	}

	/** The reads that still describe a declared source (one removed, or declared again with another plugin, no longer counts). */
	private currentReads(): { sourceId: string; read: Read }[] {
		return this.pluginSources().flatMap(entry => {
			const read = this.read.get(entry.sourceId);
			return read?.key === keyOf(entry) ? [{ sourceId: entry.sourceId, read }] : [];
		});
	}
}

/**
 * The projects a source declares it serves: the `projects` option of its entry (`flow worker source add --option
 * projects=a,b`, a comma separated string, or a list), read from the entry and never by loading the plugin. Undefined: the
 * entry declares none, so the source is not restricted. Any other shape serves no project (fail closed).
 */
function declaredProjects(entry: WorkerSourceEntry): string[] | undefined {
	const value = entry.options?.['projects'];
	if (value === undefined) {
		return undefined;
	}
	if (typeof value === 'string') {
		return value.split(',');
	}
	if (Array.isArray(value) && value.every(item => typeof item === 'string')) {
		return value as string[];
	}
	return [];
}

function keyOf(entry: WorkerSourceEntry): string {
	return JSON.stringify([entry.plugin, entry.pluginsDir, optionNamesOf(entry)]);
}

/** The names of the options stored with the entry, sorted. */
function optionNamesOf(entry: WorkerSourceEntry): string[] {
	return Object.keys(entry.options ?? {}).sort();
}

function unknownOptionsMessage(sourceId: string, unknown: UnknownOption[], accepted: readonly string[]): string {
	return (
		`worker source "${sourceId}": ${SourceOptionNames.describe(unknown, accepted)} ` +
		`The daemon reads only the declared names: a misspelt "projects" leaves the source serving every project. ` +
		`Fix: flow worker source remove ${sourceId}, then declare it again with the right option name.`
	);
}
