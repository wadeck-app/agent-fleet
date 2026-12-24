import { describe, expect, it } from 'vitest';

import { resolveSleepInhibit } from './resolveSleepInhibit.js';

const ENV = 'FLOW_DAEMON_INHIBIT_SLEEP';

describe('resolveSleepInhibit', () => {
	it('is on by default: systemd-inhibit on Linux, caffeinate on macOS', () => {
		expect([
			resolveSleepInhibit({}, 'linux'),
			resolveSleepInhibit({ [ENV]: '' }, 'linux'),
			resolveSleepInhibit({}, 'darwin'),
			resolveSleepInhibit({ [ENV]: '1' }, 'darwin'),
			resolveSleepInhibit({ [ENV]: '1' }, 'linux'),
		]).toEqual([
			{ mode: 'systemd-inhibit' },
			{ mode: 'systemd-inhibit' },
			{ mode: 'caffeinate' },
			{ mode: 'caffeinate' },
			{ mode: 'systemd-inhibit' },
		]);
	});

	it.each(['linux', 'darwin', 'win32'] as const)('is off with a visible notice naming the variable for "0" on %s', platform => {
		const result = resolveSleepInhibit({ [ENV]: '0' }, platform);

		expect(result.mode).toBe('off');
		expect(result.problem).toBeUndefined();
		expect(result.notice).toMatch(new RegExp(`${ENV}=0.*off`));
	});

	it.each(['true', 'yes', '2', ' 1'])('is off with a problem naming the accepted values for "%s"', value => {
		const result = resolveSleepInhibit({ [ENV]: value }, 'linux');

		expect(result.mode).toBe('off');
		expect(result.problem).toMatch(new RegExp(`${ENV}="${value}".*"0".*"1"`));
	});

	it.each(['win32', 'freebsd'] as const)('is off with a one-line problem naming the platform on %s, set or not', platform => {
		const unset = resolveSleepInhibit({}, platform);
		const set = resolveSleepInhibit({ [ENV]: '1' }, platform);

		for (const result of [unset, set]) {
			expect(result.mode).toBe('off');
			expect(result.problem).toMatch(new RegExp(`Linux and macOS.*${platform}.*${ENV}=0`));
		}
	});
});
