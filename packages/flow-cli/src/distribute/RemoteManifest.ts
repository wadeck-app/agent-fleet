import { RemoteCommandLine } from './RemoteCommandLine.js';

/**
 * The manifest `flow remote manifest` prints for `machine batch-allow` (machine README, section batch-allow): the exact commands that
 * `flow remote` and the sandbox image build send to a target, so its administrator signs them in one card instead of one held request
 * per call. The target matches commands byte for byte, so each option combination of RemoteCommandLine is its own entry.
 */
export interface RemoteManifestEntry {
	/** [a-z0-9-]{1,40}, unique in the manifest. */
	id: string;
	/** An exact command or a typed template (`<label:type>`), at most 512 printable ASCII characters. */
	text: string;
	/** Why the command is needed: shown to the administrator. */
	why: string;
}

export interface RemoteManifest {
	v: 1;
	name: string;
	entries: RemoteManifestEntry[];
}

const NAME = '<f:name(dot)>';
const PROJECT = '<p:name(dot)>';
const LIMIT = '<n:int(1,500)>';

// The grammar of RemoteCommandLine (option order fixed there), one entry per option combination worth signing.
const FLOW_REMOTE_ENTRIES: readonly RemoteManifestEntry[] = [
	{ id: 'flow-status', text: 'flow status', why: 'flow remote status: is the daemon up' },
	{ id: 'flow-history', text: 'flow history --json', why: 'flow remote history: the latest executions' },
	{
		id: 'flow-history-limit',
		text: `flow history --json -n ${LIMIT}`,
		why: 'flow remote history -n: a page of executions',
	},
	{
		id: 'flow-history-page',
		text: `flow history --json -n ${LIMIT} --offset <o:int(0,100000)>`,
		why: 'flow remote history -n --offset: the next pages of executions',
	},
	{
		id: 'flow-history-status',
		text: 'flow history --json --status <s:enum(completed|failed|running|queued)>',
		why: 'flow remote history --status: executions in one state',
	},
	{
		id: 'flow-history-flow',
		text: `flow history --json --flow ${NAME}`,
		why: 'flow remote history --flow: executions of one flow',
	},
	{
		id: 'flow-history-flow-limit',
		text: `flow history --json -n ${LIMIT} --flow ${NAME}`,
		why: 'flow remote history -n --flow: a page of executions of one flow',
	},
	{ id: 'flow-show', text: `flow show ${NAME} --json`, why: 'flow remote show: the definition of a flow' },
	{ id: 'flow-versions', text: `flow versions ${NAME}`, why: 'flow remote versions: the versions of a flow' },
	{
		id: 'flow-run',
		text: `flow run ${NAME} -p ${PROJECT} --json`,
		why: 'flow remote run -p: start a flow of a project (the flow runs with the rights of the daemon of the target)',
	},
	{
		id: 'flow-run-wait',
		text: `flow run ${NAME} -p ${PROJECT} --wait --timeout <t:duration(1,86400)> --json`,
		why: 'flow remote run -p --wait --timeout: start a flow and wait for its result',
	},
];

// The image build of a box (flow >= 2026.12.6-1166): one short command, the daemon of the target runs the 4-minute build.
// Sent directly through `machine run`, not through flow remote: its reference is a path, which flow remote does not accept.
// The command holds a shell substitution and quotes, which a typed template cannot carry (machine batch-allow --check refuses it):
// it is an EXACT entry, so the project is fixed in the manifest (--project).
const SANDBOX_IMAGE_RESULT: RemoteManifestEntry = {
	id: 'sandbox-image-result',
	text: 'flow show <e:name(dot)>',
	why: 'read the result of an execution (the image build) by its id',
};

function sandboxImageBuild(project: string): RemoteManifestEntry {
	return {
		id: 'sandbox-image-build',
		text: `flow run "$(npm root -g)/@wadeck-app/flow-cli/sandbox-image/build-sandbox-image.yml" -p ${project}`,
		why: `build the sandbox image from the kit shipped in the flow-cli package, in project ${project} (the daemon of the target runs it)`,
	};
}

export interface RemoteManifestOptions {
	/** Project the sandbox image build runs in; without it the build entry is left out (the caller says so). */
	project?: string;
}

export function buildRemoteManifest(options: RemoteManifestOptions = {}): RemoteManifest {
	const entries = [...FLOW_REMOTE_ENTRIES, SANDBOX_IMAGE_RESULT];
	if (options.project !== undefined) {
		entries.push(sandboxImageBuild(RemoteCommandLine.name('--project', options.project)));
	}
	return { v: 1, name: 'flow remote', entries };
}

/** The one JSON document on stdout, nothing else (the contract of `machine batch-allow --manifest -`). */
export function formatRemoteManifest(manifest: RemoteManifest = buildRemoteManifest()): string {
	return `${JSON.stringify(manifest, null, 2)}\n`;
}
