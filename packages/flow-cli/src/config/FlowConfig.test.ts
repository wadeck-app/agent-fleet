import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FlowConfigLoader } from './FlowConfig.js';

let tmpDir: string;

beforeEach(() => {
	tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'daemon-config-test-'));
});

afterEach(() => {
	fs.rmSync(tmpDir, { recursive: true, force: true });
});

function writeConfig(file: string, content: string): string {
	const p = path.join(tmpDir, file);
	fs.writeFileSync(p, content, 'utf8');
	return p;
}

describe('FlowConfigLoader.load', () => {
	it('returns FlowConfigLoader.DEFAULT when file does not exist', () => {
		const config = FlowConfigLoader.load(path.join(tmpDir, 'nonexistent.yaml'));
		expect(config).toEqual(FlowConfigLoader.DEFAULT);
	});

	it('returns FlowConfigLoader.DEFAULT when file is malformed YAML', () => {
		const file = writeConfig('bad.yaml', ':: invalid: yaml: ::');
		const config = FlowConfigLoader.load(file);
		expect(config).toEqual(FlowConfigLoader.DEFAULT);
	});

	it('overrides queue.concurrency', () => {
		const file = writeConfig('cfg.yaml', 'queue:\n  concurrency: 4\n');
		expect(FlowConfigLoader.load(file).queue.concurrency).toBe(4);
	});

	// Loopback by default: becoming reachable from the network is a decision to take, never
	// one to inherit from an upgrade (P-5).
	it('defaults the worker listener to loopback with no TLS', () => {
		const config = FlowConfigLoader.load(path.join(tmpDir, 'nonexistent.yaml'));

		expect(config.worker.bindAddress).toBe('127.0.0.1');
		expect(config.worker.tls).toBeNull();
	});

	it('overrides worker.bindAddress', () => {
		const file = writeConfig('bind.yaml', 'worker:\n  bindAddress: 0.0.0.0\n');
		expect(FlowConfigLoader.load(file).worker.bindAddress).toBe('0.0.0.0');
	});

	it('reads worker.tls as certificate and key paths', () => {
		const file = writeConfig(
			'tls.yaml',
			'worker:\n  tls:\n    cert: /etc/flow/cert.pem\n    key: /etc/flow/key.pem\n'
		);

		expect(FlowConfigLoader.load(file).worker.tls).toEqual({
			cert: '/etc/flow/cert.pem',
			key: '/etc/flow/key.pem',
		});
	});

	// Overriding one worker setting must not silently drop the others -- losing bindAddress
	// here would mean losing the loopback default.
	it('keeps the other worker defaults when one is overridden', () => {
		const file = writeConfig('partial.yaml', 'worker:\n  wsPort: 5000\n');
		const config = FlowConfigLoader.load(file);

		expect(config.worker.wsPort).toBe(5000);
		expect(config.worker.bindAddress).toBe('127.0.0.1');
	});

	describe('worker run-end settings', () => {
		it('defaults to enabled with a 30 second ack timeout', () => {
			const { worker } = FlowConfigLoader.load(path.join(tmpDir, 'nonexistent.yaml'));
			expect(worker.runEventsEnabled).toBe(true);
			expect(worker.ackTimeoutSeconds).toBe(30);
		});

		it('overrides both and keeps the other worker defaults', () => {
			const file = writeConfig('cfg.yaml', 'worker:\n  runEventsEnabled: false\n  ackTimeoutSeconds: 5\n');
			const { worker } = FlowConfigLoader.load(file);
			expect(worker.runEventsEnabled).toBe(false);
			expect(worker.ackTimeoutSeconds).toBe(5);
			expect(worker.bindAddress).toBe('127.0.0.1');
		});

		it('accepts the bounds 1 and 120', () => {
			const low = writeConfig('lo.yaml', 'worker:\n  ackTimeoutSeconds: 1\n');
			const high = writeConfig('hi.yaml', 'worker:\n  ackTimeoutSeconds: 120\n');
			expect(FlowConfigLoader.load(low).worker.ackTimeoutSeconds).toBe(1);
			expect(FlowConfigLoader.load(high).worker.ackTimeoutSeconds).toBe(120);
		});

		it.each([0, 0.5, 121, -3])('refuses worker.ackTimeoutSeconds %s with the allowed range and the file', value => {
			const file = writeConfig('bad.yaml', `worker:\n  ackTimeoutSeconds: ${String(value)}\n`);
			expect(() => FlowConfigLoader.load(file)).toThrow(
				/worker\.ackTimeoutSeconds.*bad\.yaml.*between 1 and 120/s
			);
		});

		it('refuses a non-number ack timeout', () => {
			const file = writeConfig('bad.yaml', 'worker:\n  ackTimeoutSeconds: soon\n');
			expect(() => FlowConfigLoader.load(file)).toThrow(/worker\.ackTimeoutSeconds/);
		});

		it('refuses a non-boolean kill switch', () => {
			const file = writeConfig('bad.yaml', 'worker:\n  runEventsEnabled: "no"\n');
			expect(() => FlowConfigLoader.load(file)).toThrow(/worker\.runEventsEnabled.*true or false/s);
		});
	});

	describe('worker.boundStepWaitSeconds', () => {
		it('defaults to 120 seconds', () => {
			expect(FlowConfigLoader.load(path.join(tmpDir, 'nonexistent.yaml')).worker.boundStepWaitSeconds).toBe(120);
		});

		it('overrides it and keeps the other worker defaults', () => {
			const file = writeConfig('cfg.yaml', 'worker:\n  boundStepWaitSeconds: 300\n');
			const { worker } = FlowConfigLoader.load(file);
			expect(worker.boundStepWaitSeconds).toBe(300);
			expect(worker.ackTimeoutSeconds).toBe(30);
		});

		it('accepts the bounds 1 and 600', () => {
			const low = writeConfig('lo.yaml', 'worker:\n  boundStepWaitSeconds: 1\n');
			const high = writeConfig('hi.yaml', 'worker:\n  boundStepWaitSeconds: 600\n');
			expect(FlowConfigLoader.load(low).worker.boundStepWaitSeconds).toBe(1);
			expect(FlowConfigLoader.load(high).worker.boundStepWaitSeconds).toBe(600);
		});

		it.each([0, 0.5, 601, -3])('refuses %s with the allowed range, the file and the default', value => {
			const file = writeConfig('bad.yaml', `worker:\n  boundStepWaitSeconds: ${String(value)}\n`);
			expect(() => FlowConfigLoader.load(file)).toThrow(
				/worker\.boundStepWaitSeconds.*bad\.yaml.*between 1 and 600.*default: 120/s
			);
		});

		it('refuses a non-number', () => {
			const file = writeConfig('bad.yaml', 'worker:\n  boundStepWaitSeconds: soon\n');
			expect(() => FlowConfigLoader.load(file)).toThrow(/worker\.boundStepWaitSeconds/);
		});
	});

	describe.each([
		['readinessAckSeconds', 3, 1, 60, 61],
		['readinessAnswerSeconds', 60, 1, 60, 61],
		['notReadyMaxWaitSeconds', 900, 1, 7200, 7201],
	])('worker.%s', (key, fallback, min, max, tooHigh) => {
		it(`defaults to ${String(fallback)} seconds`, () => {
			const { worker } = FlowConfigLoader.load(path.join(tmpDir, 'nonexistent.yaml'));
			expect((worker as unknown as Record<string, number>)[key]).toBe(fallback);
		});

		it(`accepts the bounds ${String(min)} and ${String(max)}`, () => {
			const low = writeConfig('lo.yaml', `worker:\n  ${key}: ${String(min)}\n`);
			const high = writeConfig('hi.yaml', `worker:\n  ${key}: ${String(max)}\n`);
			expect((FlowConfigLoader.load(low).worker as unknown as Record<string, number>)[key]).toBe(min);
			expect((FlowConfigLoader.load(high).worker as unknown as Record<string, number>)[key]).toBe(max);
		});

		it.each([0, 0.5, tooHigh, -3])('refuses %s with the allowed range, the file and the default', value => {
			const file = writeConfig('bad.yaml', `worker:\n  ${key}: ${String(value)}\n`);
			expect(() => FlowConfigLoader.load(file)).toThrow(
				new RegExp(
					`worker\\.${key}.*bad\\.yaml.*between ${String(min)} and ${String(max)}.*default: ${String(fallback)}`,
					's'
				)
			);
		});

		it('refuses a non-number', () => {
			const file = writeConfig('bad.yaml', `worker:\n  ${key}: soon\n`);
			expect(() => FlowConfigLoader.load(file)).toThrow(new RegExp(`worker\\.${key}`));
		});
	});

	describe('validation.hostToolsUnderConfinedProfile', () => {
		it('is absent by default (the accessor then answers warn)', () => {
			const config = FlowConfigLoader.load(path.join(tmpDir, 'nonexistent.yaml'));
			expect(config.validation.hostToolsUnderConfinedProfile).toBeUndefined();
		});

		it('stays absent when the file does not mention validation', () => {
			const file = writeConfig('cfg.yaml', 'logs:\n  retainDays: 7\n');
			expect(FlowConfigLoader.load(file).validation.hostToolsUnderConfinedProfile).toBeUndefined();
		});

		it.each(['warn', 'error'])('accepts %s', value => {
			const file = writeConfig('cfg.yaml', `validation:\n  hostToolsUnderConfinedProfile: ${value}\n`);
			expect(FlowConfigLoader.load(file).validation.hostToolsUnderConfinedProfile).toBe(value);
		});

		it.each(['strict', '"Warn"', '3', 'true', '""'])(
			'refuses %s, naming the key, the value and the accepted values',
			value => {
				const file = writeConfig('bad.yaml', `validation:\n  hostToolsUnderConfinedProfile: ${value}\n`);
				expect(() => FlowConfigLoader.load(file)).toThrow(
					/validation\.hostToolsUnderConfinedProfile.*bad\.yaml.*warn \| error, got /s
				);
			}
		);

		it('refuses an unknown key under validation, listing the accepted keys', () => {
			const file = writeConfig('bad.yaml', 'validation:\n  hostToolsUnderConfinedProfil: warn\n');
			expect(() => FlowConfigLoader.load(file)).toThrow(
				/validation\.hostToolsUnderConfinedProfil.*bad\.yaml.*hostToolsUnderConfinedProfile/s
			);
		});

		it('refuses a validation section that is not a mapping', () => {
			const file = writeConfig('bad.yaml', 'validation: warn\n');
			expect(() => FlowConfigLoader.load(file)).toThrow(/validation.*bad\.yaml.*mapping/s);
		});
	});

	it('overrides logs.retainDays', () => {
		const file = writeConfig('cfg.yaml', 'logs:\n  retainDays: 7\n');
		expect(FlowConfigLoader.load(file).logs.retainDays).toBe(7);
	});

	it('overrides security.allowAbsolutePaths', () => {
		const file = writeConfig('cfg.yaml', 'security:\n  allowAbsolutePaths: true\n');
		expect(FlowConfigLoader.load(file).security.allowAbsolutePaths).toBe(true);
	});

	describe('limits', () => {
		it('overrides limits.maxInjectedSteps', () => {
			const file = writeConfig('cfg.yaml', 'limits:\n  maxInjectedSteps: 5\n');
			expect(FlowConfigLoader.load(file).limits.maxInjectedSteps).toBe(5);
		});

		it('overrides limits.maxStepsPerExecution', () => {
			const file = writeConfig('cfg.yaml', 'limits:\n  maxStepsPerExecution: 10\n');
			expect(FlowConfigLoader.load(file).limits.maxStepsPerExecution).toBe(10);
		});

		it('overrides both limits independently', () => {
			const file = writeConfig('cfg.yaml', 'limits:\n  maxInjectedSteps: 3\n  maxStepsPerExecution: 15\n');
			const { limits } = FlowConfigLoader.load(file);
			expect(limits.maxInjectedSteps).toBe(3);
			expect(limits.maxStepsPerExecution).toBe(15);
		});

		it('falls back to FlowConfigLoader.DEFAULT.limits when limits section absent', () => {
			const file = writeConfig('cfg.yaml', 'queue:\n  concurrency: 2\n');
			expect(FlowConfigLoader.load(file).limits).toEqual(FlowConfigLoader.DEFAULT.limits);
		});

		it('default maxInjectedSteps is 20', () => {
			expect(FlowConfigLoader.DEFAULT.limits.maxInjectedSteps).toBe(20);
		});

		it('default maxStepsPerExecution is 50', () => {
			expect(FlowConfigLoader.DEFAULT.limits.maxStepsPerExecution).toBe(50);
		});
	});

	describe('workspace', () => {
		it('overrides workspace.retainDays', () => {
			const file = writeConfig('cfg.yaml', 'workspace:\n  retainDays: 7\n');
			expect(FlowConfigLoader.load(file).workspace.retainDays).toBe(7);
		});

		it('overrides workspace.maxWorkspaces', () => {
			const file = writeConfig('cfg.yaml', 'workspace:\n  maxWorkspaces: 10\n');
			expect(FlowConfigLoader.load(file).workspace.maxWorkspaces).toBe(10);
		});

		it('falls back to FlowConfigLoader.DEFAULT.workspace when section absent', () => {
			const file = writeConfig('cfg.yaml', 'queue:\n  concurrency: 2\n');
			expect(FlowConfigLoader.load(file).workspace).toEqual(FlowConfigLoader.DEFAULT.workspace);
		});

		it('default workspace.retainDays is 30', () => {
			expect(FlowConfigLoader.DEFAULT.workspace.retainDays).toBe(30);
		});

		it('default workspace.maxWorkspaces is 50', () => {
			expect(FlowConfigLoader.DEFAULT.workspace.maxWorkspaces).toBe(50);
		});
	});

	it('partial config: only overrides specified keys, rest falls back to defaults', () => {
		const file = writeConfig('cfg.yaml', 'limits:\n  maxInjectedSteps: 10\n');
		const config = FlowConfigLoader.load(file);
		expect(config.limits.maxInjectedSteps).toBe(10);
		expect(config.limits.maxStepsPerExecution).toBe(FlowConfigLoader.DEFAULT.limits.maxStepsPerExecution);
		expect(config.queue).toEqual(FlowConfigLoader.DEFAULT.queue);
	});

	describe('opencode', () => {
		it('section absent: both fields undefined, no error', () => {
			const file = writeConfig('cfg.yaml', 'queue:\n  concurrency: 2\n');
			expect(FlowConfigLoader.load(file).opencode).toEqual({
				configAnthropic: undefined,
				configOpenai: undefined,
			});
		});

		it('parses configAnthropic and configOpenai from an absolute path', () => {
			const file = writeConfig(
				'cfg.yaml',
				'opencode:\n  configAnthropic: /abs/path/config_claude.json\n  configOpenai: /abs/path/config_codex.json\n'
			);
			const { opencode } = FlowConfigLoader.load(file);
			expect(opencode.configAnthropic).toBe('/abs/path/config_claude.json');
			expect(opencode.configOpenai).toBe('/abs/path/config_codex.json');
		});

		it('one field present without the other: the other stays undefined', () => {
			const file = writeConfig('cfg.yaml', 'opencode:\n  configAnthropic: /abs/path/config_claude.json\n');
			const { opencode } = FlowConfigLoader.load(file);
			expect(opencode.configAnthropic).toBe('/abs/path/config_claude.json');
			expect(opencode.configOpenai).toBeUndefined();
		});

		it('expands a leading ~ to the home directory', () => {
			const file = writeConfig(
				'cfg.yaml',
				'opencode:\n  configAnthropic: ~/.config/opencode/config_claude.json\n'
			);
			const { opencode } = FlowConfigLoader.load(file);
			expect(opencode.configAnthropic).toBe(path.join(os.homedir(), '.config', 'opencode', 'config_claude.json'));
		});

		it('default opencode section has both fields undefined', () => {
			expect(FlowConfigLoader.DEFAULT.opencode).toEqual({ configAnthropic: undefined, configOpenai: undefined });
		});
	});

	describe('applyOpenCodeEnvDefaults', () => {
		it('sets OPENCODE_CONFIG_ANTHROPIC/_OPENAI from config when env is unset and the file exists', () => {
			const anthropicPath = writeConfig('config_claude.json', '{}');
			const openaiPath = writeConfig('config_codex.json', '{}');
			const env: NodeJS.ProcessEnv = {};
			FlowConfigLoader.applyOpenCodeEnvDefaults(
				{ ...FlowConfigLoader.DEFAULT, opencode: { configAnthropic: anthropicPath, configOpenai: openaiPath } },
				env
			);
			expect(env['OPENCODE_CONFIG_ANTHROPIC']).toBe(anthropicPath);
			expect(env['OPENCODE_CONFIG_OPENAI']).toBe(openaiPath);
		});

		it('does NOT override an operator-set OPENCODE_CONFIG_ANTHROPIC', () => {
			const anthropicPath = writeConfig('config_claude.json', '{}');
			const env: NodeJS.ProcessEnv = { OPENCODE_CONFIG_ANTHROPIC: '/operator/own-config.json' };
			FlowConfigLoader.applyOpenCodeEnvDefaults(
				{ ...FlowConfigLoader.DEFAULT, opencode: { configAnthropic: anthropicPath, configOpenai: undefined } },
				env
			);
			expect(env['OPENCODE_CONFIG_ANTHROPIC']).toBe('/operator/own-config.json');
		});

		it('leaves env untouched when config.opencode has no values', () => {
			const env: NodeJS.ProcessEnv = {};
			FlowConfigLoader.applyOpenCodeEnvDefaults(FlowConfigLoader.DEFAULT, env);
			expect(env['OPENCODE_CONFIG_ANTHROPIC']).toBeUndefined();
			expect(env['OPENCODE_CONFIG_OPENAI']).toBeUndefined();
		});

		it('does not set the env var and logs the exact missing path when the configured file does not exist', () => {
			const missingPath = path.join(tmpDir, 'does-not-exist', 'config_claude.json');
			const writeSpy = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
			const env: NodeJS.ProcessEnv = {};
			FlowConfigLoader.applyOpenCodeEnvDefaults(
				{ ...FlowConfigLoader.DEFAULT, opencode: { configAnthropic: missingPath, configOpenai: undefined } },
				env
			);
			expect(env['OPENCODE_CONFIG_ANTHROPIC']).toBeUndefined();
			expect(writeSpy).toHaveBeenCalledWith(
				`[flow] opencode.configAnthropic in config.yml points to '${missingPath}', but that file does not exist -- OPENCODE_CONFIG_ANTHROPIC will not be set\n`
			);
			writeSpy.mockRestore();
		});
	});
});

describe('FlowConfigLoader.loadForDaemon - one config location (D#58)', () => {
	// The daemon read ~/.flow-config.yaml while `flow worker` and plugin resolution read
	// ~/.config/flow/config.yml, so a machine with both ran on values the user was not
	// looking at. One resolver, one location, and the other file is called out.
	it('reads config.yml from the daemon directory', () => {
		writeConfig('config.yml', 'queue:\n  concurrency: 9\n');

		const { config } = FlowConfigLoader.loadForDaemon(tmpDir, path.join(tmpDir, 'absent-legacy.yaml'));

		expect(config.queue.concurrency).toBe(9);
	});

	it('reports nothing when only the current location exists', () => {
		writeConfig('config.yml', 'queue:\n  concurrency: 9\n');

		const { legacyWarning } = FlowConfigLoader.loadForDaemon(tmpDir, path.join(tmpDir, 'absent-legacy.yaml'));

		expect(legacyWarning).toBeUndefined();
	});

	// Loud, because the alternative is a daemon quietly running on settings from a file the
	// user believes is no longer read -- which is exactly what was happening.
	it('warns when the legacy file exists, naming both files', () => {
		writeConfig('config.yml', 'queue:\n  concurrency: 9\n');
		const legacy = writeConfig('legacy.yaml', 'queue:\n  concurrency: 14\n');

		const { legacyWarning } = FlowConfigLoader.loadForDaemon(tmpDir, legacy);

		expect(legacyWarning).toContain('legacy.yaml');
		expect(legacyWarning).toContain('config.yml');
	});

	// The values differ, so the warning has to say which ones are being ignored -- naming the
	// file alone leaves the user to diff two YAML files by eye.
	it('names the settings that differ between the two files', () => {
		writeConfig('config.yml', 'queue:\n  concurrency: 9\n');
		const legacy = writeConfig('legacy.yaml', 'queue:\n  concurrency: 14\n');

		const { legacyWarning } = FlowConfigLoader.loadForDaemon(tmpDir, legacy);

		expect(legacyWarning).toContain('queue.concurrency');
		expect(legacyWarning).toContain('14');
	});

	it('still warns when the current location does not exist at all', () => {
		const legacy = writeConfig('legacy.yaml', 'queue:\n  concurrency: 14\n');

		const { config, legacyWarning } = FlowConfigLoader.loadForDaemon(tmpDir, legacy);

		// Defaults apply -- the legacy file is reported, never silently adopted.
		expect(config.queue.concurrency).toBe(FlowConfigLoader.DEFAULT.queue.concurrency);
		expect(legacyWarning).toContain('legacy.yaml');
	});

	it('does not warn about a legacy file whose values all match', () => {
		writeConfig('config.yml', 'queue:\n  concurrency: 14\n');
		const legacy = writeConfig('legacy.yaml', 'queue:\n  concurrency: 14\n');

		const { legacyWarning } = FlowConfigLoader.loadForDaemon(tmpDir, legacy);

		expect(legacyWarning).toContain('legacy.yaml');
		expect(legacyWarning).not.toContain('queue.concurrency');
	});
});

describe('FlowConfigLoader.load - requests', () => {
	const load = (yamlText: string): ReturnType<typeof FlowConfigLoader.load> => FlowConfigLoader.load(writeConfig('requests.yaml', yamlText));
	const enabled = 'requests:\n  enabled: true\n  workerName: mac-m2\n  coordinator: thinkcentre\n';

	it('is off by default, with a 30 s poll, no worker name and no coordinator', () => {
		expect(FlowConfigLoader.DEFAULT.requests).toEqual({
			enabled: false,
			collectWorkers: false,
			workerName: undefined,
			coordinator: undefined,
			pollSeconds: 30,
			storeDir: undefined,
		});
	});

	it('reads every key', () => {
		const config = load(`${enabled}  pollSeconds: 5\n  storeDir: ${JSON.stringify(path.join(tmpDir, 'store'))}\n`);
		expect(config.requests).toEqual({ enabled: true, collectWorkers: false, workerName: 'mac-m2', coordinator: 'thinkcentre', pollSeconds: 5, storeDir: path.join(tmpDir, 'store') });
	});

	it('expands a leading ~ in storeDir', () => {
		expect(load(`${enabled}  storeDir: ~/requests\n`).requests.storeDir).toBe(path.join(os.homedir(), 'requests'));
	});

	it('collectWorkers alone is valid: a coordinator needs no workerName and no coordinator', () => {
		const { requests } = load('requests:\n  collectWorkers: true\n');
		expect(requests).toMatchObject({ enabled: false, collectWorkers: true, workerName: undefined, coordinator: undefined });
	});

	it('collectWorkers does not relax the worker role: enabled still requires workerName and coordinator', () => {
		expect(() => load('requests:\n  enabled: true\n  collectWorkers: true\n')).toThrow('requests.workerName is not set');
		expect(load(`${enabled}  collectWorkers: true\n`).requests).toMatchObject({ enabled: true, collectWorkers: true });
	});

	it('accepts a disabled section without a worker name', () => {
		expect(load('requests:\n  enabled: false\n  pollSeconds: 60\n').requests.enabled).toBe(false);
	});

	it.each([
		['a scalar section', 'requests: true\n', 'requests in'],
		['an unknown key', 'requests:\n  poll: 5\n', 'requests.poll in'],
		['a non-boolean enabled', 'requests:\n  enabled: "yes"\n', 'requests.enabled in'],
		['a non-boolean collectWorkers', 'requests:\n  collectWorkers: "yes"\n', 'requests.collectWorkers in'],
		['enabled without workerName', 'requests:\n  enabled: true\n', 'requests.workerName is not set'],
		['enabled without coordinator', 'requests:\n  enabled: true\n  workerName: mac-m2\n', 'requests.coordinator is not set'],
		['a blank coordinator', 'requests:\n  coordinator: " "\n', 'requests.coordinator in'],
		['a coordinator starting with a dash', 'requests:\n  coordinator: "-x"\n', 'requests.coordinator in'],
		['a non-string coordinator', 'requests:\n  coordinator: 7\n', 'requests.coordinator in'],
		['a blank workerName','requests:\n  workerName: " "\n', 'requests.workerName in'],
		['a non-string workerName', 'requests:\n  workerName: 12\n', 'requests.workerName in'],
		['a pollSeconds below 5', `${enabled}  pollSeconds: 4\n`, 'requests.pollSeconds in'],
		['a fractional pollSeconds', `${enabled}  pollSeconds: 5.5\n`, 'requests.pollSeconds in'],
		['a string pollSeconds', `${enabled}  pollSeconds: "30"\n`, 'requests.pollSeconds in'],
		['a relative storeDir', `${enabled}  storeDir: requests\n`, 'requests.storeDir in'],
		['a non-string storeDir', `${enabled}  storeDir: 3\n`, 'requests.storeDir in'],
	])('refuses %s, naming the key and a fix', (_name, text, expected) => {
		expect(() => load(text)).toThrow(expected);
		expect(() => load(text)).toThrow(/Fix|Set requests/);
	});
});

describe('FlowConfigLoader.load - dispatch', () => {
	const load = (yamlText: string): ReturnType<typeof FlowConfigLoader.load> => FlowConfigLoader.load(writeConfig('dispatch.yaml', yamlText));

	it('defaults to 120 s of presence freshness, 600 s to answer and a 30 s retry', () => {
		expect(FlowConfigLoader.DEFAULT.dispatch).toEqual({ presenceFreshnessSeconds: 120, answerTimeoutSeconds: 600, retrySeconds: 30 });
	});

	it('keeps the defaults when the section is absent', () => {
		expect(load('queue:\n  concurrency: 2\n').dispatch).toEqual(FlowConfigLoader.DEFAULT.dispatch);
	});

	it('reads every key', () => {
		expect(load('dispatch:\n  presenceFreshnessSeconds: 60\n  answerTimeoutSeconds: 1\n  retrySeconds: 5\n').dispatch).toEqual({
			presenceFreshnessSeconds: 60,
			answerTimeoutSeconds: 1,
			retrySeconds: 5,
		});
	});

	it('overrides one key and keeps the defaults of the others', () => {
		expect(load('dispatch:\n  retrySeconds: 10\n').dispatch).toEqual({ presenceFreshnessSeconds: 120, answerTimeoutSeconds: 600, retrySeconds: 10 });
	});

	it.each([
		['a scalar section', 'dispatch: true\n', 'dispatch in'],
		['an unknown key', 'dispatch:\n  retry: 5\n', 'dispatch.retry in'],
		['a zero presenceFreshnessSeconds', 'dispatch:\n  presenceFreshnessSeconds: 0\n', 'dispatch.presenceFreshnessSeconds in'],
		['a negative answerTimeoutSeconds', 'dispatch:\n  answerTimeoutSeconds: -3\n', 'dispatch.answerTimeoutSeconds in'],
		['a fractional retrySeconds', 'dispatch:\n  retrySeconds: 2.5\n', 'dispatch.retrySeconds in'],
		['a string retrySeconds', 'dispatch:\n  retrySeconds: "30"\n', 'dispatch.retrySeconds in'],
		['a null retrySeconds', 'dispatch:\n  retrySeconds: null\n', 'dispatch.retrySeconds in'],
	])('refuses %s, naming the key, the file and a fix', (_name, text, expected) => {
		expect(() => load(text)).toThrow(expected);
		expect(() => load(text)).toThrow('dispatch.yaml');
		expect(() => load(text)).toThrow(/Fix/);
	});
});
