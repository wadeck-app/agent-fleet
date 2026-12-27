// Worker-type plugin "sandbox" (implementation "exec"): the flow daemon asks it for a worker, it starts the sandbox wrapper
// (wrapper.cjs, next to this file) that runs the steps of a bound run inside an sbx sandbox.
//
// Plain, self-contained ES module: it is loaded by the daemon from a plugins directory with no node_modules beside it, so it
// imports only node: modules. Everything heavy (the engine, the sandbox layer) lives in wrapper.cjs, a separate process.
// Built into dist-plugin/plugin-sandbox/ by `npm run bundle --workspace flow-sandbox`; declared with
//   flow worker source add <id> --provider sandbox --plugin sandbox.exec --plugins-dir <dist-plugin> --option projects=<ids> ...
// (README, "Plugin"). A flow asks for it with `requires: [sandbox]` (or `profile: untrusted-code`); declaring guarantees makes the source requirement-only in the core.
//
// Three environment variables exist for TESTS ONLY, read from the daemon's own environment:
//   FLOW_SANDBOX_PLUGIN_WRAPPER     path of a script that stands in for wrapper.cjs
//   FLOW_SANDBOX_PLUGIN_DISPOSE_MS  total bound of dispose() instead of 25 s
//   FLOW_SANDBOX_AWS_STUB           absolute path of a node script that stands in for the `aws` CLI inside the wrapper (forwarded to it by INHERITED;
//                                   the wrapper logs a WARNING, and refuses a path that is not an existing file)
//   FLOW_SANDBOX_SKIP_HOST_CHECKS   exactly 1: the wrapper does not check the host (/dev/kvm on Linux) and logs a WARNING; any other non-empty value stops it
//                                   (forwarded to it by INHERITED; for a test that injects a mock sbx with the sbxPath option)
// FLOW_SANDBOX_PRESENCE_DIR (the wrapper's own setting) is honoured when looking for a wrapper that is already alive.
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const PLUGIN_DIRECTORY = dirname(fileURLToPath(import.meta.url));
const PREFLIGHT_TIMEOUT_MS = 25_000;
const DISPOSE_BOUND_MS = 25_000;
const STDERR_TAIL_LINES = 20;
const STDERR_TAIL_CHARACTERS = 4000;

/** name -> a short example shown with every error about it */
const EXAMPLES = {
	projects: 'projects=ab12cd34,ef56ab78 (registry ids, see `flow project list`)',
	region: 'region=us-east-1',
	profiles:
		'profiles=claude=my-sso-profile,codex=my-sso-profile (the alias is the tool name: claude, codex, opencode)',
	image: 'image=flow-sandbox:m7',
	pull: 'pull=never',
	cpus: 'cpus=2',
	memory: 'memory=2g',
	maxConcurrentSandboxes: 'maxConcurrentSandboxes=4',
	idleStopMinutes: 'idleStopMinutes=5',
	extraAllowedHosts: 'extraAllowedHosts=registry.example.org:443,*.npmjs.org:443',
	acceptSshAgentForwarding: 'acceptSshAgentForwarding=true',
	ssoRenewCommand:
		'ssoRenewCommand=/opt/auto-aws-sso --profile {profile} --if-expired (absolute executable, then arguments separated by spaces; no shell)',
	sbxPath: 'sbxPath=C:\\Users\\me\\AppData\\Local\\DockerSandboxes\\bin\\sbx.exe',
};
/** The model CLIs a step can run (src/runtime/ModelTool.ts: a test keeps the two lists equal). */
const MODEL_TOOL_NAMES = ['claude', 'codex', 'opencode'];
/** A profile alias (src/aws/ProfileAlias.ts PROFILE_ALIAS_PATTERN: a test keeps the two expressions equal). */
const PROFILE_ALIAS_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
/** An AWS region (src/aws/AwsRegion.ts AWS_REGION_PATTERN: a test keeps the two expressions equal). */
const AWS_REGION_PATTERN = /^[a-z]{2}(-[a-z]+)+-\d$/;
const REQUIRED = ['projects', 'region', 'profiles'];
const MAX_VALUE_LENGTH = 512;
const CONTROL_CHARACTER = /[\u0000-\u001f\u007f]/;

/** The plugin's own errors are plain: a plugin loaded from a directory cannot use flow's PluginConfigurationError class. */
function fail(message) {
	const error = new Error(message);
	error.name = 'PluginConfigurationError';
	return error;
}

function optionError(name, problem) {
	return fail(`worker type sandbox: option "${name}" ${problem}. Example: --option ${EXAMPLES[name]}`);
}

function list(name, value) {
	const items = value.split(',');
	if (items.some(item => item === '' || item.trim() !== item)) {
		throw optionError(name, 'has an empty item or spaces around an item (items are separated by single commas)');
	}
	return items;
}

function whole(name, value) {
	if (!/^[1-9]\d*$/.test(value)) {
		throw optionError(name, `must be a whole number of at least 1, found "${value}"`);
	}
	return value;
}

/** The flat `--option key=value` strings as a checked object. Every problem names the option and gives an example. */
/** `repository:tag` (registry, namespace and registry port allowed) or `repository@digest`. */
function isTaggedImage(image) {
	if (image.includes('@')) {
		const [repository = '', digest = ''] = image.split('@');
		return repository !== '' && /^[a-z0-9]+:[A-Za-z0-9]+$/.test(digest);
	}
	const lastSegment = image.slice(image.lastIndexOf('/') + 1);
	const separator = lastSegment.indexOf(':');
	return separator > 0 && separator < lastSegment.length - 1;
}

/** The supported option whose name is at most two edits away from `name` (case-insensitive), if exactly one is the closest. */
function nearestOption(name) {
	const lower = name.toLowerCase();
	let best;
	let bestDistance = 3;
	for (const known of Object.keys(EXAMPLES)) {
		const distance = editDistance(lower, known.toLowerCase());
		if (distance < bestDistance) {
			best = known;
			bestDistance = distance;
		}
	}
	return best;
}

function editDistance(left, right) {
	let previous = Array.from({ length: right.length + 1 }, (_unused, index) => index);
	for (let row = 1; row <= left.length; row += 1) {
		const current = [row];
		for (let column = 1; column <= right.length; column += 1) {
			const substitution = previous[column - 1] + (left[row - 1] === right[column - 1] ? 0 : 1);
			current[column] = Math.min(previous[column] + 1, current[column - 1] + 1, substitution);
		}
		previous = current;
	}
	return previous[right.length];
}

function parseOptions(raw) {
	if (raw === undefined || raw === null) {
		raw = {};
	}
	if (typeof raw !== 'object' || Array.isArray(raw)) {
		throw fail('worker type sandbox: the source options must be key=value pairs');
	}
	for (const name of Object.keys(raw)) {
		if (!Object.hasOwn(EXAMPLES, name)) {
			const near = nearestOption(name);
			throw fail(
				`worker type sandbox: Unknown option "${name}".${near === undefined ? '' : ` Did you mean "${near}"?`} Supported options: ${Object.keys(EXAMPLES).join(', ')}. Nothing was applied, so fix the name rather than assuming a default took effect. Example: --option ${EXAMPLES[near ?? 'cpus']}`
			);
		}
		const value = raw[name];
		if (typeof value !== 'string') {
			throw optionError(name, `must be a string, found ${JSON.stringify(value)}`);
		}
		if (value.trim() === '') {
			throw optionError(name, 'is empty (leave the option out to use the default)');
		}
		if (value.length > MAX_VALUE_LENGTH) {
			throw optionError(name, `must be at most ${MAX_VALUE_LENGTH} characters`);
		}
		if (CONTROL_CHARACTER.test(value)) {
			throw optionError(name, 'must not contain a control character');
		}
	}
	for (const name of REQUIRED) {
		if (raw[name] === undefined) {
			throw fail(
				`worker type sandbox: option "${name}" is required. The daemon hands a plugin source no projects, region or AWS profile of its own. Example: --option ${EXAMPLES[name]}`
			);
		}
	}

	const projects = list('projects', raw.projects);
	if (new Set(projects).size !== projects.length) {
		throw optionError('projects', 'names a project twice');
	}
	if (projects.some(id => !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(id))) {
		throw optionError(
			'projects',
			'has an id with a character a project id cannot have (letters, digits, ".", "_", "-")'
		);
	}
	if (!AWS_REGION_PATTERN.test(raw.region)) {
		throw optionError('region', `is not an AWS region, found "${raw.region}"`);
	}

	// alias=host profile; the entry is split at the FIRST "=", so a host profile may contain "=". A comma separates entries,
	// so a profile name with a comma cannot be written: it is refused, never cut.
	// The alias is the TOOL NAME (claude, codex, opencode): each tool uses its own. One lone entry whose alias is not a tool name keeps
	// the older meaning (it applies to every tool). Same rules as src/aws/ProfileAliases.ts (a test keeps them equal), alias characters included.
	const entries = list('profiles', raw.profiles);
	const bad = entries.find(entry => entry.indexOf('=') < 1 || entry.endsWith('='));
	if (bad !== undefined) {
		throw optionError(
			'profiles',
			`has the entry "${bad}" which is not alias=profile (a comma separates entries, so a profile name cannot contain one)`
		);
	}
	const profiles = entries.map(entry => ({
		alias: entry.slice(0, entry.indexOf('=')),
		hostProfile: entry.slice(entry.indexOf('=') + 1),
	}));
	for (const { alias, hostProfile } of profiles) {
		if (!PROFILE_ALIAS_PATTERN.test(alias)) {
			throw optionError(
				'profiles',
				`has the alias "${alias}" which is not valid: use 1 to 64 letters, digits, "_" or "-" (the alias travels in a URL and in the AWS config of the VM; a dot is not allowed)`
			);
		}
		if (/[\0\r\n]/.test(hostProfile)) {
			throw optionError(
				'profiles',
				`has a profile with characters that are not allowed ("${alias}=${hostProfile}")`
			);
		}
	}
	const duplicate = profiles.find(
		(entry, index) => profiles.findIndex(other => other.alias === entry.alias) !== index
	);
	if (duplicate !== undefined) {
		throw optionError('profiles', `names the alias "${duplicate.alias}" twice (one alias per tool)`);
	}
	const notTools = profiles.filter(({ alias }) => !MODEL_TOOL_NAMES.includes(alias));
	if (profiles.length > 1 && notTools.length > 0) {
		throw optionError(
			'profiles',
			`has several entries, so the aliases must all be tool names (${MODEL_TOOL_NAMES.join(', ')}) because each tool uses the alias of its own name; "${notTools[0].alias}" is not one. Name the aliases after the tools, or keep one single entry to give every tool the same profile`
		);
	}
	const profileEntries = profiles.map(({ alias, hostProfile }) => `${alias}=${hostProfile}`);

	const parsed = { projects, region: raw.region, profileEntries, extraAllowedHosts: [] };
	if (raw.image !== undefined) {
		if (/\s/.test(raw.image)) {
			throw optionError('image', 'must not contain whitespace');
		}
		if (raw.image.startsWith('-')) {
			throw optionError('image', 'must not start with "-" (it would be read as an option)');
		}
		// repository:tag (or repository@digest): the image preflight matches `sbx template ls` rows, which a bare tag such as `m6` can never match. The same
		// rule as src/sandbox-image/ImageReference.ts (a test keeps them equal); refused, not completed: a guessed repository would run another image than the one written here.
		if (!isTaggedImage(raw.image)) {
			throw optionError(
				'image',
				`must be a repository:tag reference such as flow-sandbox:m7 (the tag you gave to build-image.mjs --tag; \`sbx template ls\` lists them), found "${raw.image}"`
			);
		}
		parsed.image = raw.image;
	}
	if (raw.pull !== undefined) {
		if (!['always', 'missing', 'never'].includes(raw.pull)) {
			throw optionError('pull', 'must be one of always, missing or never');
		}
		parsed.pull = raw.pull;
	}
	if (raw.cpus !== undefined) {
		parsed.cpus = whole('cpus', raw.cpus);
	}
	if (raw.maxConcurrentSandboxes !== undefined) {
		parsed.maxConcurrentSandboxes = whole('maxConcurrentSandboxes', raw.maxConcurrentSandboxes);
	}
	if (raw.memory !== undefined) {
		const match = /^([1-9]\d*)([mMgG])$/.exec(raw.memory);
		if (match === null) {
			throw optionError('memory', `must look like 512m or 2g (binary units), found "${raw.memory}"`);
		}
		if (Number(match[1]) * (match[2].toLowerCase() === 'g' ? 1024 : 1) < 512) {
			throw optionError('memory', 'must be at least 512m (the sbx minimum)');
		}
		parsed.memory = `${match[1]}${match[2].toLowerCase()}`;
	}
	if (raw.idleStopMinutes !== undefined) {
		if (!/^\d+(?:\.\d+)?$/.test(raw.idleStopMinutes) || Number(raw.idleStopMinutes) <= 0) {
			throw optionError(
				'idleStopMinutes',
				`must be a positive number of minutes, found "${raw.idleStopMinutes}"`
			);
		}
		if (Number(raw.idleStopMinutes) > 1440) {
			throw optionError('idleStopMinutes', 'must be at most 1440 (24 hours)');
		}
		parsed.idleStopMinutes = raw.idleStopMinutes;
	}
	if (raw.extraAllowedHosts !== undefined) {
		const hosts = list('extraAllowedHosts', raw.extraAllowedHosts);
		const wrong = hosts.find(
			host =>
				!/^[A-Za-z0-9*][A-Za-z0-9.*-]*:\d{1,5}$/.test(host) ||
				Number(host.slice(host.lastIndexOf(':') + 1)) > 65535
		);
		if (wrong !== undefined) {
			throw optionError('extraAllowedHosts', `has the entry "${wrong}" which is not host:port`);
		}
		parsed.extraAllowedHosts = hosts;
	}
	if (raw.acceptSshAgentForwarding !== undefined) {
		if (raw.acceptSshAgentForwarding !== 'true' && raw.acceptSshAgentForwarding !== 'false') {
			throw optionError('acceptSshAgentForwarding', 'must be true or false');
		}
		parsed.acceptSshAgentForwarding = raw.acceptSshAgentForwarding === 'true';
	}
	if (raw.ssoRenewCommand !== undefined) {
		// The command a sandbox never names: only this operator option starts it, with no shell, when a host SSO session has expired.
		const words = raw.ssoRenewCommand.split(' ').filter(word => word !== '');
		if (!isAbsolute(words[0])) {
			throw optionError('ssoRenewCommand', `must start with an absolute path to the renewer, found ${words[0]}`);
		}
		if (!isFile(words[0])) {
			throw optionError('ssoRenewCommand', `has an executable that is not a file that exists: ${words[0]}`);
		}
		parsed.ssoRenewCommand = words;
	}
	if (raw.sbxPath !== undefined) {
		// The network form is recognised by its syntax, before `isAbsolute`: on a POSIX host `\\server\share\sbx.exe` is not absolute and
		// would otherwise get the less specific message.
		if (/^(?:\\\\|\/\/)/.test(raw.sbxPath)) {
			throw optionError('sbxPath', 'must be a local path, not a network path');
		}
		if (!isAbsolute(raw.sbxPath)) {
			throw optionError('sbxPath', 'must be an absolute path');
		}
		if (!isFile(raw.sbxPath)) {
			throw optionError('sbxPath', `must be a file that exists, found ${raw.sbxPath}`);
		}
		parsed.sbxPath = raw.sbxPath;
	}
	return parsed;
}

/** One wrapper per source: 1 to 12 lowercase letters or digits, derived from the source id (a short hash keeps similar ids apart). */
function wrapperId(sourceId) {
	const base =
		sourceId
			.toLowerCase()
			.replace(/[^a-z0-9]/g, '')
			.slice(0, 8) || 'sbx';
	return base + createHash('sha256').update(sourceId).digest('hex').slice(0, 4);
}

/** The wrapper's command line. Nothing secret is in it: the launch credential travels in the environment. */
function wrapperArguments(parsed, sourceId) {
	const argv = ['--wrapper-id', wrapperId(sourceId)];
	for (const id of parsed.projects) argv.push('--project-id', id);
	for (const entry of parsed.profileEntries) argv.push('--profile', entry);
	argv.push('--region', parsed.region);
	const pairs = [
		['--image', parsed.image],
		['--pull', parsed.pull],
		['--cpus', parsed.cpus],
		['--memory', parsed.memory],
		['--max-sandboxes', parsed.maxConcurrentSandboxes],
		['--idle-minutes', parsed.idleStopMinutes],
	];
	for (const [flag, value] of pairs)
		if (value !== undefined) {
			argv.push(flag, value);
		}
	for (const host of parsed.extraAllowedHosts) argv.push('--extra-allowed-host', host);
	if (parsed.acceptSshAgentForwarding === true) {
		argv.push('--accept-ssh-agent-forwarding');
	}
	// One token per word: a word that starts with "-" must not be read as an option of the wrapper.
	for (const word of parsed.ssoRenewCommand ?? []) argv.push(`--sso-renew-arg=${word}`);
	// The wrapper refuses a step the daemon did not route by one of this source's guarantees (RequiresGuard).
	argv.push('--require-guarantees');
	return argv;
}

function isFile(file) {
	try {
		return statSync(file).isFile();
	} catch {
		return false;
	}
}

let overrideAnnounced = false;
function wrapperPath() {
	const override = process.env.FLOW_SANDBOX_PLUGIN_WRAPPER;
	if (override !== undefined && !overrideAnnounced) {
		overrideAnnounced = true;
		process.stderr.write(
			`[sandbox plugin] WARNING: FLOW_SANDBOX_PLUGIN_WRAPPER is set, so ${override} replaces wrapper.cjs. This is for tests only: unset it in production.\n`
		);
	}
	return process.env.FLOW_SANDBOX_PLUGIN_WRAPPER ?? join(PLUGIN_DIRECTORY, 'wrapper.cjs');
}

/**
 * What the wrapper may inherit from the daemon: the minimum a process needs to run, find its profile and sbx, and reach the
 * network. NOT the daemon's provider keys, health token or other FLOW_* variables. Matched without regard to case (Windows).
 * What remains is listed in the README ("Plugin").
 */
const INHERITED = [
	/^(?:path|pathext|systemroot|windir|comspec|temp|tmp|tmpdir|home|homedrive|homepath|userprofile|username|user|logname|lang|tz|shell|programdata|allusersprofile|appdata|localappdata|programfiles(?:\(x86\))?|processor_architecture|number_of_processors|os)$/i,
	/^lc_/i,
	/^aws_/i,
	/^sbx_/i,
	/^xdg_config_home$/i,
	/^flow_config_dir$/i,
	/^flow_sandbox_/i,
	/^(?:https?_proxy|all_proxy|no_proxy|node_extra_ca_certs|ssl_cert_file|ssl_cert_dir)$/i,
];

function childEnvironment(additions, parsed) {
	const environment = {};
	for (const [name, value] of Object.entries(process.env)) {
		if (INHERITED.some(pattern => pattern.test(name))) {
			environment[name] = value;
		}
	}
	Object.assign(environment, additions);
	if (parsed.sbxPath !== undefined) {
		environment.SBX_PATH = parsed.sbxPath;
	}
	return environment;
}

/** What can be checked when the source is built: the artifact, sbx and the image (the wrapper does the sbx part, in its `preflight` mode). */
function preflight(parsed, sourceId) {
	const wrapper = wrapperPath();
	if (!existsSync(wrapper)) {
		throw fail(
			`worker type sandbox: the wrapper ${wrapper} does not exist. Build the plugin with "npm run bundle --workspace flow-sandbox" and declare the source with --plugins-dir <repository>/packages/flow-sandbox/dist-plugin, then restart the daemon.`
		);
	}
	const result = spawnSync(process.execPath, [wrapper, 'preflight', ...wrapperArguments(parsed, sourceId)], {
		windowsHide: true,
		env: childEnvironment(
			{
				FLOW_DAEMON_WS_URL: 'ws://127.0.0.1:0',
				FLOW_WORKER_SOURCE_ID: sourceId,
				FLOW_WORKER_TOKEN: 'preflight-only',
			},
			parsed
		),
		encoding: 'utf8',
		timeout: PREFLIGHT_TIMEOUT_MS,
	});
	if (result.error !== undefined) {
		throw fail(
			`worker type sandbox: the environment check could not run (${result.error.message}). Wrapper: ${wrapper}`
		);
	}
	if (result.status !== 0) {
		const text = `${result.stderr ?? ''}`.trim().slice(-2000) || `exit code ${result.status}`;
		throw fail(`worker type sandbox: this machine cannot run sandboxes yet:\n${text}`);
	}
}

function presenceAlive(id) {
	const directory = process.env.FLOW_SANDBOX_PRESENCE_DIR ?? join(homedir(), '.config', 'flow', 'sandbox-presence');
	try {
		const record = JSON.parse(readFileSync(join(directory, `${id}.json`), 'utf8'));
		process.kill(record.pid, 0);
		return record.pid;
	} catch (error) {
		return error?.code === 'EPERM' ? true : undefined;
	}
}

/**
 * Removes the launch credential from a text, however it was cut: exactly, with whitespace or a line break inside it, and any
 * run of 64 hexadecimal digits (the shape of every launch credential) as a second net. Used on a WHOLE buffer, never on a
 * piece, so a credential split across chunks cannot slip through.
 */
function scrub(text, token) {
	let result = text.replace(/FLOW_WORKER_TOKEN=\S+/g, 'FLOW_WORKER_TOKEN=[redacted]');
	if (token) {
		const pattern = token
			.split('')
			.map(character => character.replace(/[.*+?^${}()|[\]\\-]/g, '\\$&'))
			.join('\\s*');
		result = result.replace(new RegExp(pattern, 'g'), '[redacted]');
	}
	return result.replace(/[0-9a-fA-F](?:\s*[0-9a-fA-F]){63,}/g, '[redacted]');
}

/** Replaced by a test to make a spawn fail; the daemon never changes it. */
let spawnProcess = spawn;

function createInstance(context) {
	const sourceId = context.sourceId;
	const parsed = parseOptions(context.options);
	preflight(parsed, sourceId);
	const id = wrapperId(sourceId);

	let child;
	let exited = true;
	let spawnedWith;
	let failure;
	let stderrRaw = '';
	let pendingLine = '';
	let disposing;

	function describeFailure(found) {
		const how = found.signal ? `was ended by ${found.signal}` : `exited with code ${found.code}`;
		return (
			`worker source "${sourceId}": the sandbox wrapper started by an earlier ask ${how} after that ask returned, so no worker joined. ` +
			`Its last output: ${found.tail || '(none)'} ` +
			`Fix the cause shown above (it is also in the daemon log as "[source ${sourceId}]" lines); the next ask starts a new wrapper.`
		);
	}

	function waitExit(milliseconds) {
		if (exited) {
			return Promise.resolve();
		}
		return new Promise(resolve => {
			const timer = setTimeout(resolve, milliseconds);
			child.once('exit', () => {
				clearTimeout(timer);
				resolve();
			});
		});
	}

	return {
		// What the workers of this source enforce, read by the daemon for routing (a flow's `requires:`); never worker labels. Declaring any makes the source requirement-only: it never gets a step without requirements. A subset of
		// the manifest list below. Kept equal to SANDBOX_GUARANTEES (src/exec/wrapper/RequiresGuard.ts) by a test; the reasons for each entry,
		// and for the one that is NOT listed (net=filtered), are there.
		guarantees: [...GUARANTEES],
		// The workspace kinds this type accepts (may only narrow the manifest's list). In-place and readonly would expose <project>/.flow and
		// .git/hooks; a worktree has a .git file whose gitdir is outside the mounts. Kept equal to SANDBOX_WORKSPACE_KINDS by a test.
		workspaces: [...WORKSPACES],
		source: {
			async obtainWorker(request) {
				if (disposing !== undefined) {
					throw new Error(
						`worker source "${sourceId}": the sandbox worker type was disposed (the daemon is stopping or the source was removed), no wrapper is started.`
					);
				}
				if (typeof request.authToken !== 'string' || request.authToken === '') {
					throw new Error(
						`worker source "${sourceId}": the daemon gave no launch credential (request.authToken), and a wrapper that cannot present one can never register. ` +
							'Declare the source with --plugin and --plugins-dir so that the daemon mints one per ask, and use a flow version that does.'
					);
				}
				if (failure !== undefined) {
					const found = failure;
					failure = undefined;
					throw new Error(describeFailure(found));
				}
				// Nothing is started: { launched: false } gives the credential minted for this ask back to the daemon (it caps them per source).
				if (!exited) {
					return { launched: false };
				}
				const other = presenceAlive(id);
				if (other !== undefined) {
					process.stderr.write(
						`[source ${sourceId}] a wrapper (${other === true ? 'pid unknown' : `pid ${other}`}) of this source is already running; not starting a second one.\n`
					);
					return { launched: false };
				}
				const token = request.authToken;
				const started = spawnProcess(process.execPath, [wrapperPath(), ...wrapperArguments(parsed, sourceId)], {
					windowsHide: true,
					env: childEnvironment(
						{
							FLOW_DAEMON_WS_URL: request.daemonEndpoint,
							FLOW_WORKER_SOURCE_ID: request.sourceId,
							FLOW_WORKER_PROJECTS: parsed.projects.join(','),
							FLOW_WORKER_TOKEN: token,
						},
						parsed
					),
					stdio: ['ignore', 'ignore', 'pipe'],
				});
				// Handlers BEFORE anything can throw: Node reports a failed spawn as an 'error' event after the spawn call returned, and an
				// 'error' event nobody listens to is an uncaught exception IN THE DAEMON.
				const mine = () => child === started;
				stderrRaw = '';
				pendingLine = '';
				started.on('error', error => {
					if (!mine()) {
						return;
					}
					failure = { code: 'start-error', tail: scrub(error.message, token), token };
					exited = true;
				});
				started.stderr?.on('data', data => {
					if (!mine()) {
						return;
					}
					stderrRaw = (stderrRaw + data.toString()).slice(-STDERR_TAIL_CHARACTERS * 2);
					// Forwarded line by line, each line scrubbed whole: a credential cut between two chunks is rejoined first.
					pendingLine += data.toString();
					const lines = pendingLine.split('\n');
					pendingLine = lines.pop() ?? '';
					for (const line of lines)
						if (line !== '') {
							process.stderr.write(`[source ${sourceId}] ${scrub(line, token)}\n`);
						}
				});
				started.on('exit', (code, signal) => {
					if (!mine()) {
						return;
					}
					exited = true;
					if (pendingLine !== '') {
						process.stderr.write(`[source ${sourceId}] ${scrub(pendingLine, token)}\n`);
					}
					pendingLine = '';
					if (disposing === undefined && (code !== 0 || signal)) {
						const lines = scrub(stderrRaw, token)
							.split('\n')
							.filter(line => line.trim() !== '');
						failure = {
							code,
							signal,
							tail: lines.slice(-STDERR_TAIL_LINES).join(' | ').slice(-STDERR_TAIL_CHARACTERS),
							token,
						};
					}
				});
				if (started.pid === undefined) {
					throw new Error(
						`worker source "${sourceId}": the wrapper process could not be started (no pid); check that node (${process.execPath}) and ${wrapperPath()} can be run by the daemon's user.`
					);
				}
				child = started;
				exited = false;
				spawnedWith = token;
				// The wrapper's lifetime is its own (it leaves when the daemon connection closes); the daemon must not wait for it.
				started.unref();
				started.stderr?.unref?.();
				// A worker is starting: its credential must stay valid (anything but { launched: false } keeps it).
				return { launched: true };
			},
		},
		// No `run` hook in v1: the wrapper declares run-events and removes its sandbox when the daemon says a run ended.
		dispose() {
			disposing ??= (async () => {
				try {
					if (child === undefined || exited) {
						return;
					}
					const total = Number(process.env.FLOW_SANDBOX_PLUGIN_DISPOSE_MS ?? DISPOSE_BOUND_MS);
					// The wrapper leaves by itself once the daemon closes its socket; ask politely, then insist, within the bound.
					await waitExit(total * 0.6);
					// Windows has no polite signal: child.kill() is TerminateProcess on the wrapper alone, which skips its own
					// cleanup and leaves its descendants. taskkill /T ends the whole tree; POSIX gets SIGTERM, which the wrapper handles.
					if (!exited) {
						if (process.platform === 'win32') {
							spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true });
						} else {
							child.kill();
						}
					}
					await waitExit(total * 0.3);
					if (!exited) {
						child.kill('SIGKILL');
					}
					await waitExit(total * 0.1);
				} catch {
					// dispose never throws: a leftover wrapper is the next start's `leftover list`
				}
			})();
			return disposing;
		},
	};
}

/** The guarantees of the sandbox worker type (see RequiresGuard.ts for what backs each). The static upper bound is the manifest's, the instance repeats it. */
const GUARANTEES = Object.freeze([
	'clean=run',
	'env=clean',
	'fs=confined',
	'fs=readonly-enforced',
	'ports=private',
	'sandbox',
]);

/** The workspace provider kinds of the sandbox worker type (see SandboxableWorkspace.ts for why only pool). */
const WORKSPACES = Object.freeze(['pool']);

export const manifest = {
	pluginId: 'sandbox',
	manifestVersion: '1',
	implementations: {
		'worker-type': {
			exec: {
				version: 1,
				guarantees: [...GUARANTEES],
				workspaces: [...WORKSPACES],
				// The option names, read by `flow worker source add` to refuse a misspelt --option. Taken from the table that parseOptions
				// reports unknown names against (EXAMPLES), never a second list; a test keeps it equal to the names the parser reads.
				options: Object.keys(EXAMPLES),
				provider: async context => createInstance(context),
			},
		},
	},
};

/** For the tests of this plugin; not part of the plugin contract. */
export const internals = {
	parseOptions,
	wrapperId,
	wrapperArguments,
	MODEL_TOOL_NAMES,
	PROFILE_ALIAS_PATTERN_SOURCE: PROFILE_ALIAS_PATTERN.source,
	AWS_REGION_PATTERN_SOURCE: AWS_REGION_PATTERN.source,
	setSpawn(implementation) {
		spawnProcess = implementation ?? spawn;
	},
};
