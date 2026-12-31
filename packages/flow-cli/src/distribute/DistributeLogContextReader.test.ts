import { describe, expect, it } from 'vitest';

import { DistributeRefusal } from './DistributeRefusal.js';
import { DistributeLogContextReader } from './DistributeLogContextReader.js';

const env = (extra: Record<string, string> = {}): NodeJS.ProcessEnv => ({
	MACHINE_LOG_PROPOSAL_ID: 'prop-1',
	MACHINE_LOG_AT: '1766656800',
	MACHINE_LOG_PROPOSER: 'mac',
	MACHINE_LOG_SELF: 'win',
	MACHINE_LOG_ORIGIN: 'ignored',
	...extra,
});

describe('DistributeLogContextReader', () => {
	it('reads id, date (ISO), proposer and self; never the origin', () => {
		expect(DistributeLogContextReader.read(env())).toEqual({ proposalId: 'prop-1', at: '2025-12-25T10:00:00.000Z', proposer: 'mac', self: 'win' });
	});

	it('proposer and self are optional', () => {
		const context = DistributeLogContextReader.read(env({ MACHINE_LOG_PROPOSER: '', MACHINE_LOG_SELF: '' }));
		expect(context.proposer).toBeUndefined();
		expect(context.self).toBeUndefined();
	});

	it.each([
		['no proposal id', env({ MACHINE_LOG_PROPOSAL_ID: '' }), /MACHINE_LOG_PROPOSAL_ID is not set/],
		['no date', env({ MACHINE_LOG_AT: '' }), /MACHINE_LOG_AT is not set/],
		['a date that is not a number', env({ MACHINE_LOG_AT: 'yesterday' }), /epoch seconds/],
		['a zero date', env({ MACHINE_LOG_AT: '0' }), /epoch seconds/],
	])('refuses %s', (_name, input, message) => {
		expect(() => DistributeLogContextReader.read(input)).toThrow(DistributeRefusal);
		expect(() => DistributeLogContextReader.read(input)).toThrow(message);
	});
});
