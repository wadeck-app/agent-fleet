import { describe, expect, it } from 'vitest';

import { resolveSleepInhibit } from './resolveSleepInhibit.js';

const ENV = 'FLOW_DAEMON_INHIBIT_SLEEP';

describe('resolveSleepInhibit', () => {
	it('is off without a problem when unset, empty or "0"', () => {
		expect([
			resolveSleepInhibit({}, 'linux'),
			resolveSleepInhibit({ [ENV]: '' }, 'linux'),
			resolveSleepInhibit({ [ENV]: '0' }, 'win32'),
		]).toEqual([{ enabled: false }, { enabled: false }, { enabled: false }]);
	});

	it('is on for "1" on Linux', () => {
		expect(resolveSleepInhibit({ [ENV]: '1' }, 'linux')).toEqual({ enabled: true });
	});

	it.each(['true', 'yes', '2', ' 1'])('is off with a problem naming the accepted values for "%s"', value => {
		const result = resolveSleepInhibit({ [ENV]: value }, 'linux');

		expect(result.enabled).toBe(false);
		expect(result.problem).toMatch(new RegExp(`${ENV}="${value}".*"1".*"0"`));
	});

	it('is off with a Linux-only problem for "1" on another platform', () => {
		const result = resolveSleepInhibit({ [ENV]: '1' }, 'win32');

		expect(result.enabled).toBe(false);
		expect(result.problem).toMatch(/Linux-only.*win32/);
	});
});
