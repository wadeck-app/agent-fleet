/**
 * DaemonConfig -- centralised configuration management for the flow daemon.
 *
 * Source of truth for all defaults and user-overridable values.
 * User config file: `~/.config/flow/config.yml` (D#58). `~/.flow-config.yaml` is the old
 * location and is no longer read -- see {@link FlowConfigLoader.loadForDaemon}.
 *
 *   RULE: Adding a new config value requires ALL of the following steps:
 *   1. Add to FlowConfigData interface with JSDoc.
 *   2. Add to FlowConfig.DEFAULT with the default value.
 *   3. Add to FlowConfig.load() merge (spread the new section).
 *   4. Add to ~/.config/flow/config.yml (commented, showing the default) -- MANDATORY.
 *   5. Add a test in FlowConfig.test.ts covering the override.
 *
 * Skipping step 4 means the user cannot discover or override the value.
 */
import * as yaml from 'js-yaml';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import { HOST_TOOLS_MODES, type HostToolsMode } from './HostToolsMode.js';

/** The config file the daemon used to read, kept only to warn that it no longer does. */
const LEGACY_CONFIG_FILE = '.flow-config.yaml';

/**
 * Every setting, read through a typed accessor.
 *
 * Spelled out rather than walked reflectively so the comparison stays type-checked: a setting
 * that is renamed breaks this list at compile time instead of silently dropping out of the
 * warning. A setting missing from here is only absent from that warning, never from the config.
 */
const COMPARED_SETTINGS: { path: string; read: (config: FlowConfigData) => unknown }[] = [
	{ path: 'queue.concurrency', read: config => config.queue.concurrency },
	{ path: 'logs.retainDays', read: config => config.logs.retainDays },
	{ path: 'worker.wsPort', read: config => config.worker.wsPort },
	{ path: 'worker.bindAddress', read: config => config.worker.bindAddress },
	{ path: 'worker.tls', read: config => config.worker.tls },
	{ path: 'worker.runEventsEnabled', read: config => config.worker.runEventsEnabled },
	{ path: 'worker.ackTimeoutSeconds', read: config => config.worker.ackTimeoutSeconds },
	{ path: 'worker.boundStepWaitSeconds', read: config => config.worker.boundStepWaitSeconds },
	{ path: 'worker.readinessAckSeconds', read: config => config.worker.readinessAckSeconds },
	{ path: 'worker.readinessAnswerSeconds', read: config => config.worker.readinessAnswerSeconds },
	{ path: 'worker.notReadyMaxWaitSeconds', read: config => config.worker.notReadyMaxWaitSeconds },
	{ path: 'security.allowAbsolutePaths', read: config => config.security.allowAbsolutePaths },
	{ path: 'limits.maxInjectedSteps', read: config => config.limits.maxInjectedSteps },
	{ path: 'limits.maxStepsPerExecution', read: config => config.limits.maxStepsPerExecution },
	{ path: 'workspace.retainDays', read: config => config.workspace.retainDays },
	{ path: 'workspace.maxWorkspaces', read: config => config.workspace.maxWorkspaces },
	{ path: 'opencode.configAnthropic', read: config => config.opencode.configAnthropic },
	{ path: 'opencode.configOpenai', read: config => config.opencode.configOpenai },
];

/**
 * Names the settings where the legacy file disagrees with the config in use.
 *
 * Compared against the *effective* config, so a legacy value that happens to match a default
 * is not reported as ignored -- it is not being ignored in any way the user would notice.
 */
function describeDifferences(legacy: FlowConfigData, inUse: FlowConfigData): string[] {
	const differences: string[] = [];
	for (const setting of COMPARED_SETTINGS) {
		const legacyValue = setting.read(legacy);
		if (JSON.stringify(legacyValue) === JSON.stringify(setting.read(inUse))) continue;
		differences.push(`${setting.path}=${JSON.stringify(legacyValue)}`);
	}
	return differences;
}

export interface FlowConfigData {
	queue: {
		/** Max concurrent step executions. Default: 1. */
		concurrency: number;
		/**
		 * Silence after which an executing step is treated as stuck, in seconds. Default: 1800.
		 *
		 * Only the daemon can notice this: a wedged worker keeps its socket open and answers pings.
		 */
		stepSilenceLimitSeconds: number;
	};
	logs: {
		/** How many days to keep execution logs. Default: 30. */
		retainDays: number;
	};
	worker: {
		/** WebSocket port for worker<->daemon communication. null = auto (httpPort+1). Default: null. */
		wsPort: number | null;
		/**
		 * Address the worker listener binds. Default: '127.0.0.1'.
		 *
		 * Anything wider makes the daemon reachable from the network and therefore requires
		 * `worker.tls`: every non-loopback connection must be encrypted, and the daemon refuses
		 * rather than warns. Binding wide without TLS is a startup error, not a silent downgrade.
		 */
		bindAddress: string;
		/**
		 * PEM certificate and key for the worker listener. Default: null (plaintext, loopback only).
		 *
		 * Paths, not inline material -- a key pasted into config is a key in version control.
		 */
		tls: { cert: string; key: string } | null;
		/**
		 * Kill switch of the run-end notification (`run_end`), the only thing that talks to workers declaring the
		 * `run-events` feature about the end of a run. Default: true.
		 *
		 * Off, the daemon behaves exactly as it did before the feature existed: nothing is sent, nothing is
		 * awaited, the workspace is released at once. Turn it off if a worker of that kind misbehaves.
		 */
		runEventsEnabled: boolean;
		/**
		 * How long the daemon waits, in seconds, for the workers that served a run to settle and then to acknowledge
		 * `run_end`, before it releases the run's workspace anyway (with an error naming what was left running).
		 * Default: 30. Must be between 1 and 120.
		 *
		 * The two waits are each bounded by this value, so releasing a finished run can take up to twice as long;
		 * stopping the daemon only waits for the acknowledgements, so it is bounded by one timeout, however many
		 * runs and workers there are.
		 */
		ackTimeoutSeconds: number;
		/**
		 * How long, in seconds, a step with requirements (`requires:` / `profile:`) waits for a worker whose source
		 * guarantees them to be connected before it is FAILED. Default: 120. Must be between 1 and 600.
		 *
		 * Such a step never runs on another worker, so it cannot be left queued forever when nobody who meets the
		 * requirements shows up. The clock only runs while no such worker is connected: a busy one is a queue to wait in.
		 */
		boundStepWaitSeconds: number;
		/**
		 * Readiness question, phase 1 (`readiness` workers only): how long, in seconds, a worker has to acknowledge it with
		 * `readiness_alive`. No ack = the worker is unresponsive, treated as not ready (`worker-unresponsive`). Default: 3.
		 * Must be between 1 and 60. Not the same timer as `readinessAnswerSeconds` nor `notReadyMaxWaitSeconds`.
		 */
		readinessAckSeconds: number;
		/**
		 * Readiness question, phase 2: how long, in seconds, an acknowledged worker has to send its verdict (`ready` or
		 * `not_ready`). No verdict = not ready (`no-readiness-answer-in-time`). Default: 60. Must be between 1 and 60 (hard cap).
		 */
		readinessAnswerSeconds: number;
		/**
		 * How long, in seconds, a step is kept queued while the worker it was to go to is not ready, before it is FAILED with
		 * the last reason. Default: 900. Must be between 1 and 7200. The worker is asked again after its own `retryAfter`.
		 */
		notReadyMaxWaitSeconds: number;
	};
	security: {
		/** Allow flow files outside cwd / home directory. Default: false. */
		allowAbsolutePaths: boolean;
	};
	limits: {
		/** Max steps allowed per single provideSteps call. Default: 20. */
		maxInjectedSteps: number;
		/** Max total steps (initial + injected) per execution. Default: 50. */
		maxStepsPerExecution: number;
	};
	workspace: {
		/** How many days to retain workspace directories. Default: 30. */
		retainDays: number;
		/** Maximum number of workspace directories to keep. Oldest are pruned first. Default: 50. */
		maxWorkspaces: number;
	};
	opencode: {
		/**
		 * Path to the opencode config used for Anthropic-family models. Default: undefined (no
		 * global default -- OpenCodeModelProvider falls back to its own conventional path).
		 *
		 * Global-only: no project-local override. A daemon can serve steps from several projects
		 * at once, so a project-local value here would leak one project's AWS-profile-scoped
		 * config into another project's steps -- the exact bug class D#58 already fixed once for
		 * this same config file.
		 */
		configAnthropic: string | undefined;
		/** Path to the opencode config used for OpenAI-on-Bedrock models. Default: undefined. */
		configOpenai: string | undefined;
	};
	validation: {
		/**
		 * What a step declaring `hostTools` under a confined profile gets: `warn` (reported) or `error` (refused).
		 * Default: undefined, read as `warn` through `resolveHostToolsMode` (HostToolsMode.ts).
		 *
		 * Global-only: a project must not relax or tighten the check for the others.
		 */
		hostToolsUnderConfinedProfile: HostToolsMode | undefined;
	};
	/** Worker side of the flow requests received through `machine` (docs/flow-request-format.md). Opt-in. */
	requests: {
		/** Starts the request loop in the daemon. Default: false. Nothing runs, nothing is read, when false. */
		enabled: boolean;
		/**
		 * Coordinator role, independent of the worker role: the daemon reads the worker-registration and worker-presence
		 * documents from the machine inbox into the worker directory (docs/flow-worker-directory.md). Default: false.
		 * Needs neither workerName nor coordinator; shares pollSeconds with the worker loop.
		 */
		collectWorkers: boolean;
		/** The name of this machine as known by `machine` (reported as `by`). Required when enabled; no hostname fallback. */
		workerName: string | undefined;
		/** The machine that dispatches requests and receives this worker's registration and presence. Required when enabled; no default. */
		coordinator: string | undefined;
		/** Seconds between two reads of the inbox. Default: 30. Whole number, at least 5. */
		pollSeconds: number;
		/** Where the request records are kept. Default: undefined, read as `<flow config dir>/requests`. Absolute path or `~/...`. */
		storeDir: string | undefined;
	};
	/** Coordinator side of the flow requests: when a worker counts as awake and how long to wait for it (docs/flow-worker-directory.md). */
	dispatch: {
		/** A worker presence older than this, in seconds, means "not awake". Default: 120. Whole number, at least 1. */
		presenceFreshnessSeconds: number;
		/** Seconds a chosen worker has to list the request as running or answer with a result. Default: 600. Whole number, at least 1. */
		answerTimeoutSeconds: number;
		/** Seconds between two looks at a pending request. Default: 30. Whole number, at least 1. */
		retrySeconds: number;
	};
}

/**
 * Expands a leading `~` to the user's home directory. No-op for any other path shape.
 *
 * Matches the convention `defaultOpenCodeConfigPath` (flow-engine's OpenCodeModelProvider) already
 * uses to build its own default path -- `path.join(os.homedir(), ...)` -- rather than inventing a
 * separate expansion rule for this one setting.
 */
function expandHome(value: string): string {
	if (value === '~') return os.homedir();
	if (value.startsWith('~/') || value.startsWith('~\\')) return path.join(os.homedir(), value.slice(2));
	return value;
}

/** Range of `worker.ackTimeoutSeconds`: under a second no worker can answer, over two minutes a stop would hang. */
const MIN_ACK_TIMEOUT_SECONDS = 1;
const MAX_ACK_TIMEOUT_SECONDS = 120;

/** Range of `worker.boundStepWaitSeconds`: under a second no worker can be obtained, over ten minutes a missing worker type hides for too long. */
const MIN_BOUND_STEP_WAIT_SECONDS = 1;
const MAX_BOUND_STEP_WAIT_SECONDS = 600;

/** Range of `worker.readinessAckSeconds`: the worker only has to say it is alive. */
const MIN_READINESS_ACK_SECONDS = 1;
const MAX_READINESS_ACK_SECONDS = 60;

/** Range of `worker.readinessAnswerSeconds`: the cap is hard, a longer check belongs in the worker's own not_ready + retryAfter. */
const MIN_READINESS_ANSWER_SECONDS = 1;
const MAX_READINESS_ANSWER_SECONDS = 60;

/** Range of `worker.notReadyMaxWaitSeconds`. */
const MIN_NOT_READY_MAX_WAIT_SECONDS = 1;
const MAX_NOT_READY_MAX_WAIT_SECONDS = 7200;

/** Smallest `requests.pollSeconds`: each poll starts the `machine` program. */
const MIN_REQUEST_POLL_SECONDS = 5;

/** Keys accepted under `requests`. */
const REQUESTS_KEYS: readonly string[] = ['enabled', 'collectWorkers', 'workerName', 'coordinator', 'pollSeconds', 'storeDir'];

/** Keys accepted under `dispatch`; each is a whole number of seconds, at least 1. */
const DISPATCH_KEYS: readonly string[] = ['presenceFreshnessSeconds', 'answerTimeoutSeconds', 'retrySeconds'];

/** Keys accepted under `validation`. */
const VALIDATION_KEYS: readonly string[] = ['hostToolsUnderConfinedProfile'];

// Keep FlowConfig as a type alias for backward compatibility with callers using `type FlowConfig`.
export type FlowConfig = FlowConfigData;

export class FlowConfigLoader {
	static readonly DEFAULT: FlowConfigData = {
		queue: { concurrency: 1, stepSilenceLimitSeconds: 1800 },
		logs: { retainDays: 30 },
		worker: {
			wsPort: null,
			bindAddress: '127.0.0.1',
			tls: null,
			runEventsEnabled: true,
			ackTimeoutSeconds: 30,
			boundStepWaitSeconds: 120,
			readinessAckSeconds: 3,
			readinessAnswerSeconds: 60,
			notReadyMaxWaitSeconds: 900,
		},
		security: { allowAbsolutePaths: false },
		limits: {
			maxInjectedSteps: 20,
			maxStepsPerExecution: 50,
		},
		workspace: { retainDays: 30, maxWorkspaces: 50 },
		opencode: { configAnthropic: undefined, configOpenai: undefined },
		validation: { hostToolsUnderConfinedProfile: undefined },
		requests: { enabled: false, collectWorkers: false, workerName: undefined, coordinator: undefined, pollSeconds: 30, storeDir: undefined },
		dispatch: { presenceFreshnessSeconds: 120, answerTimeoutSeconds: 600, retrySeconds: 30 },
	};

	/**
	 * Loads the daemon's config from the single location that counts (D#58).
	 *
	 * This exists because there were two. The daemon read `~/.flow-config.yaml` while
	 * `flow worker` and plugin resolution read `~/.config/flow/config.yml`, so a machine with
	 * both ran on values the user was not looking at -- one file said concurrency 14, the other
	 * said 3, and nothing said which won.
	 *
	 * The legacy file is **never** merged or adopted. It is reported, with the settings that
	 * differ spelled out, because a warning naming only the file leaves the user to diff two
	 * YAML files by eye.
	 *
	 * @param daemonDir - where `config.yml` lives, normally `ConfigDir.get('flow')`
	 * @param legacyConfigFile - the old path to check for and complain about
	 * @returns the config, plus a warning the caller must surface when one is warranted
	 */
	static loadForDaemon(
		daemonDir: string,
		// violations-suppress: shared/no-out-of-repo-path the legacy file being warned about really did live in the user's home; looking anywhere else would never find it
		legacyConfigFile: string = path.join(os.homedir(), LEGACY_CONFIG_FILE)
	): { config: FlowConfigData; legacyWarning?: string } {
		const configFile = path.join(daemonDir, 'config.yml');
		const config = FlowConfigLoader.load(configFile);
		if (!fs.existsSync(legacyConfigFile)) return { config };

		const legacy = FlowConfigLoader.load(legacyConfigFile);
		const differences = describeDifferences(legacy, config);
		const detail =
			differences.length === 0
				? 'Its values match the ones in use, so nothing is being ignored right now.'
				: `These settings in it are being ignored: ${differences.join(', ')}.`;

		return {
			config,
			legacyWarning:
				`"${legacyConfigFile}" is no longer read. The daemon's config is "${configFile}". ${detail} ` +
				`Move anything you still want into that file and delete the old one.`,
		};
	}

	/**
	 * Load and merge user config from the given YAML file with the default config.
	 * Unknown keys are ignored; missing keys fall back to defaults.
	 */
	static load(configFile: string): FlowConfigData {
		if (!fs.existsSync(configFile)) return FlowConfigLoader.DEFAULT;
		let merged: FlowConfigData;
		try {
			const loaded = yaml.load(fs.readFileSync(configFile, 'utf8'), {
				schema: yaml.JSON_SCHEMA,
			}) as Partial<FlowConfigData>;
			merged = {
				queue: { ...FlowConfigLoader.DEFAULT.queue, ...loaded?.queue },
				logs: { ...FlowConfigLoader.DEFAULT.logs, ...loaded?.logs },
				worker: { ...FlowConfigLoader.DEFAULT.worker, ...loaded?.worker },
				security: { ...FlowConfigLoader.DEFAULT.security, ...loaded?.security },
				limits: { ...FlowConfigLoader.DEFAULT.limits, ...loaded?.limits },
				workspace: { ...FlowConfigLoader.DEFAULT.workspace, ...loaded?.workspace },
				// Taken as written (not spread): a scalar here must reach assertValidationSettings, not be turned into keys.
				validation: loaded?.validation === undefined ? FlowConfigLoader.DEFAULT.validation : loaded.validation,
				// A scalar here must reach assertRequestsSettings, not be turned into keys; unknown keys are kept for it to report.
				requests: FlowConfigLoader.isMapping(loaded?.requests)
					? {
							...FlowConfigLoader.DEFAULT.requests,
							...loaded.requests,
							...(typeof loaded.requests.storeDir === 'string' ? { storeDir: expandHome(loaded.requests.storeDir) } : {}),
						}
					: loaded?.requests === undefined
						? FlowConfigLoader.DEFAULT.requests
						: loaded.requests,
				// A scalar here must reach assertDispatchSettings, not be turned into keys; unknown keys are kept for it to report.
				dispatch: FlowConfigLoader.isMapping(loaded?.dispatch)
					? { ...FlowConfigLoader.DEFAULT.dispatch, ...loaded.dispatch }
					: loaded?.dispatch === undefined
						? FlowConfigLoader.DEFAULT.dispatch
						: loaded.dispatch,
				opencode: {
					...FlowConfigLoader.DEFAULT.opencode,
					...loaded?.opencode,
					...(loaded?.opencode?.configAnthropic !== undefined
						? { configAnthropic: expandHome(loaded.opencode.configAnthropic) }
						: {}),
					...(loaded?.opencode?.configOpenai !== undefined
						? { configOpenai: expandHome(loaded.opencode.configOpenai) }
						: {}),
				},
			};
		} catch {
			process.stderr.write('Warning: daemon config could not be parsed, using defaults.\n');
			return FlowConfigLoader.DEFAULT;
		}
		// Outside the try: a value out of range is not a parse problem to fall back from, it is a mistake to report.
		FlowConfigLoader.assertWorkerRunEndSettings(merged, configFile);
		FlowConfigLoader.assertValidationSettings(merged, configFile);
		FlowConfigLoader.assertRequestsSettings(merged, configFile);
		FlowConfigLoader.assertDispatchSettings(merged, configFile);
		return merged;
	}

	/** @throws Error naming the key, the value and the fix: a silently defaulted timing would send requests on rules the user did not choose. */
	private static assertDispatchSettings(config: FlowConfigData, configFile: string): void {
		const section: unknown = config.dispatch;
		if (!FlowConfigLoader.isMapping(section)) {
			throw new Error(
				`dispatch in "${configFile}" must be a mapping (accepted keys: ${DISPATCH_KEYS.join(', ')}), got ${JSON.stringify(section)}. Fix or remove the key.`
			);
		}
		for (const key of Object.keys(section)) {
			if (!DISPATCH_KEYS.includes(key)) {
				throw new Error(
					`dispatch.${key} in "${configFile}" is not a known setting (accepted keys: ${DISPATCH_KEYS.join(', ')}). Fix or remove the key.`
				);
			}
		}
		for (const key of DISPATCH_KEYS) {
			const value: unknown = section[key];
			if (typeof value !== 'number' || !Number.isInteger(value) || value < 1) {
				const fallback = FlowConfigLoader.DEFAULT.dispatch[key as keyof FlowConfigData['dispatch']];
				throw new Error(
					`dispatch.${key} in "${configFile}" must be a whole number of seconds, at least 1, got ${JSON.stringify(value)}. Fix or remove the key (default: ${String(fallback)}).`
				);
			}
		}
	}

	private static isMapping(value: unknown): value is Record<string, unknown> {
		return typeof value === 'object' && value !== null && !Array.isArray(value);
	}

	/**
	 * @throws Error naming the key, the value and the fix: a request loop that silently does not start (or starts under a
	 *         guessed name) would leave the requesters waiting for results nobody sends.
	 */
	private static assertRequestsSettings(config: FlowConfigData, configFile: string): void {
		const section: unknown = config.requests;
		if (!FlowConfigLoader.isMapping(section)) {
			throw new Error(
				`requests in "${configFile}" must be a mapping (accepted keys: ${REQUESTS_KEYS.join(', ')}), got ${JSON.stringify(section)}. Fix or remove the key.`
			);
		}
		for (const key of Object.keys(section)) {
			if (!REQUESTS_KEYS.includes(key)) {
				throw new Error(
					`requests.${key} in "${configFile}" is not a known setting (accepted keys: ${REQUESTS_KEYS.join(', ')}). Fix or remove the key.`
				);
			}
		}
		const { enabled, collectWorkers, workerName, coordinator, pollSeconds, storeDir } = config.requests;
		if (typeof enabled !== 'boolean') {
			throw new Error(
				`requests.enabled in "${configFile}" must be true or false, got ${JSON.stringify(enabled)}. Fix or remove the key (default: false).`
			);
		}
		if (typeof collectWorkers !== 'boolean') {
			throw new Error(
				`requests.collectWorkers in "${configFile}" must be true or false, got ${JSON.stringify(collectWorkers)}. Fix or remove the key (default: false).`
			);
		}
		if (workerName !== undefined && (typeof workerName !== 'string' || workerName.trim() === '')) {
			throw new Error(
				`requests.workerName in "${configFile}" must be a non-empty string (the machine name as known by "machine"), got ${JSON.stringify(workerName)}. Fix or remove the key.`
			);
		}
		if (enabled && workerName === undefined) {
			throw new Error(
				`requests.enabled is true in "${configFile}" but requests.workerName is not set. Set requests.workerName to the name of this machine as known by "machine" (no hostname is guessed), or set requests.enabled to false.`
			);
		}
		if (coordinator !== undefined && (typeof coordinator !== 'string' || coordinator.trim() === '' || coordinator.startsWith('-'))) {
			throw new Error(
				`requests.coordinator in "${configFile}" must be a non-empty machine name not starting with "-", got ${JSON.stringify(coordinator)}. Fix or remove the key.`
			);
		}
		if (enabled && coordinator === undefined) {
			throw new Error(
				`requests.enabled is true in "${configFile}" but requests.coordinator is not set. Set requests.coordinator to the name, as known by "machine", of the machine that dispatches requests (it receives the registration and presence of this worker), or set requests.enabled to false.`
			);
		}
		if (typeof pollSeconds !== 'number' || !Number.isInteger(pollSeconds) || pollSeconds < MIN_REQUEST_POLL_SECONDS) {
			throw new Error(
				`requests.pollSeconds in "${configFile}" must be a whole number of seconds, at least ${String(MIN_REQUEST_POLL_SECONDS)}, got ${JSON.stringify(pollSeconds)}. Fix or remove the key (default: 30).`
			);
		}
		if (storeDir !== undefined && (typeof storeDir !== 'string' || !path.isAbsolute(storeDir))) {
			throw new Error(
				`requests.storeDir in "${configFile}" must be an absolute path (or start with ~/), got ${JSON.stringify(storeDir)}. Fix or remove the key (default: <flow config dir>/requests).`
			);
		}
	}

	/**
	 * @throws Error naming the key, the value and the accepted ones: an unrecognised mode must not fall back to `warn`,
	 *         the user who wrote `error` (or a typo of it) believes the check is strict.
	 */
	private static assertValidationSettings(config: FlowConfigData, configFile: string): void {
		const section: unknown = config.validation;
		if (typeof section !== 'object' || section === null || Array.isArray(section)) {
			throw new Error(
				`validation in "${configFile}" must be a mapping (accepted keys: ${VALIDATION_KEYS.join(', ')}), got ${JSON.stringify(section)}. Fix or remove the key.`
			);
		}
		for (const key of Object.keys(section)) {
			if (!VALIDATION_KEYS.includes(key)) {
				throw new Error(
					`validation.${key} in "${configFile}" is not a known setting (accepted keys: ${VALIDATION_KEYS.join(', ')}). Fix or remove the key.`
				);
			}
		}
		const mode = config.validation.hostToolsUnderConfinedProfile;
		if (mode !== undefined && !HOST_TOOLS_MODES.includes(mode)) {
			throw new Error(
				`validation.hostToolsUnderConfinedProfile in "${configFile}" must be one of ${HOST_TOOLS_MODES.join(' | ')}, got ${JSON.stringify(mode)}. Fix or remove the key (default: warn).`
			);
		}
	}

	/**
	 * @throws Error naming the key, the value, the allowed values and the file, because silently using the default
	 *         would leave the user believing their timeout or kill switch is in force.
	 */
	private static assertWorkerRunEndSettings(config: FlowConfigData, configFile: string): void {
		const { runEventsEnabled, ackTimeoutSeconds } = config.worker;
		if (typeof runEventsEnabled !== 'boolean') {
			throw new Error(
				`worker.runEventsEnabled in "${configFile}" must be true or false, got ${JSON.stringify(runEventsEnabled)}. Fix or remove the key (default: true).`
			);
		}
		if (
			typeof ackTimeoutSeconds !== 'number' ||
			!Number.isInteger(ackTimeoutSeconds) ||
			ackTimeoutSeconds < MIN_ACK_TIMEOUT_SECONDS ||
			ackTimeoutSeconds > MAX_ACK_TIMEOUT_SECONDS
		) {
			throw new Error(
				`worker.ackTimeoutSeconds in "${configFile}" must be a whole number of seconds between ${String(MIN_ACK_TIMEOUT_SECONDS)} and ${String(MAX_ACK_TIMEOUT_SECONDS)}, got ${JSON.stringify(ackTimeoutSeconds)}. Fix or remove the key (default: 30).`
			);
		}
		const { boundStepWaitSeconds } = config.worker;
		if (
			typeof boundStepWaitSeconds !== 'number' ||
			!Number.isInteger(boundStepWaitSeconds) ||
			boundStepWaitSeconds < MIN_BOUND_STEP_WAIT_SECONDS ||
			boundStepWaitSeconds > MAX_BOUND_STEP_WAIT_SECONDS
		) {
			throw new Error(
				`worker.boundStepWaitSeconds in "${configFile}" must be a whole number of seconds between ${String(MIN_BOUND_STEP_WAIT_SECONDS)} and ${String(MAX_BOUND_STEP_WAIT_SECONDS)}, got ${JSON.stringify(boundStepWaitSeconds)}. Fix or remove the key (default: 120).`
			);
		}
		const { readinessAckSeconds, readinessAnswerSeconds, notReadyMaxWaitSeconds } = config.worker;
		FlowConfigLoader.assertWholeSeconds('readinessAckSeconds', readinessAckSeconds, configFile, [
			MIN_READINESS_ACK_SECONDS,
			MAX_READINESS_ACK_SECONDS,
			3,
		]);
		FlowConfigLoader.assertWholeSeconds('readinessAnswerSeconds', readinessAnswerSeconds, configFile, [
			MIN_READINESS_ANSWER_SECONDS,
			MAX_READINESS_ANSWER_SECONDS,
			60,
		]);
		FlowConfigLoader.assertWholeSeconds('notReadyMaxWaitSeconds', notReadyMaxWaitSeconds, configFile, [
			MIN_NOT_READY_MAX_WAIT_SECONDS,
			MAX_NOT_READY_MAX_WAIT_SECONDS,
			900,
		]);
	}

	/** @throws Error naming the key, the file, the range and the default when `value` is not a whole number of seconds in `[min, max]`. */
	private static assertWholeSeconds(
		key: string,
		value: unknown,
		configFile: string,
		[min, max, fallback]: [number, number, number]
	): void {
		if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
			throw new Error(
				`worker.${key} in "${configFile}" must be a whole number of seconds between ${String(min)} and ${String(max)}, got ${JSON.stringify(value)}. Fix or remove the key (default: ${String(fallback)}).`
			);
		}
	}

	/**
	 * Sets OPENCODE_CONFIG_ANTHROPIC / _OPENAI on the given env from `config.opencode`, so they
	 * flow through the existing daemon -> worker forwarding chain (WindowsDaemonEnv.ts's
	 * PASSTHROUGH_ENV_VARS, ForkWorkerSource.ts's buildEnv()) with no changes to either file.
	 *
	 * Must run on the daemon process itself, before any worker is forked -- a value set only on a
	 * worker's env would not survive the next daemon restart or additional workers.
	 *
	 * Never overrides a value the operator already set: config.yml is a convenience default, not
	 * a forced value. An operator who exported OPENCODE_CONFIG_ANTHROPIC themselves knows what
	 * they are doing; config.yml must not silently override that.
	 *
	 * A config.yml path that does not exist on disk is reported, not silently dropped -- same
	 * "[flow] ..." stderr channel FlowIndex.ts's daemon-mode startup already uses for the
	 * legacy-config warning (both are config.yml diagnostics printed by the daemon process).
	 */
	static applyOpenCodeEnvDefaults(config: FlowConfigData, env: NodeJS.ProcessEnv = process.env): void {
		FlowConfigLoader.applyOneOpenCodeEnvDefault(
			'OPENCODE_CONFIG_ANTHROPIC',
			'opencode.configAnthropic',
			config.opencode.configAnthropic,
			env
		);
		FlowConfigLoader.applyOneOpenCodeEnvDefault(
			'OPENCODE_CONFIG_OPENAI',
			'opencode.configOpenai',
			config.opencode.configOpenai,
			env
		);
	}

	private static applyOneOpenCodeEnvDefault(
		envVar: string,
		configKey: string,
		configuredPath: string | undefined,
		env: NodeJS.ProcessEnv
	): void {
		if (configuredPath === undefined || env[envVar] !== undefined) return;
		if (!fs.existsSync(configuredPath)) {
			process.stderr.write(
				`[flow] ${configKey} in config.yml points to '${configuredPath}', but that file does not exist -- ${envVar} will not be set\n`
			);
			return;
		}
		env[envVar] = configuredPath;
	}
}
