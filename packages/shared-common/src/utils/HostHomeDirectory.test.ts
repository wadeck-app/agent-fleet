import * as os from 'node:os';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';

import { FLOW_HOME_DIR_ENV, hostHomeDirectory } from './HostHomeDirectory';

describe('hostHomeDirectory', () => {
	it('falls back to os.homedir() when the variable is unset', () => {
		expect(hostHomeDirectory({})).toBe(os.homedir());
	});

	it('treats an empty value as unset', () => {
		expect(hostHomeDirectory({ [FLOW_HOME_DIR_ENV]: '' })).toBe(os.homedir());
	});

	it('returns the override when it is absolute', () => {
		const override = path.resolve(path.sep, 'custom-home');
		expect(hostHomeDirectory({ [FLOW_HOME_DIR_ENV]: override })).toBe(override);
	});

	it('throws an actionable error when the override is relative', () => {
		expect(() => hostHomeDirectory({ [FLOW_HOME_DIR_ENV]: 'relative/home' })).toThrow(/FLOW_HOME_DIR must be an absolute path/);
	});
});
