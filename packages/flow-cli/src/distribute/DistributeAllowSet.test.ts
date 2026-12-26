import { describe, expect, it } from 'vitest';

import { DistributeAllowSet } from './DistributeAllowSet.js';
import { DistributeCommands } from './DistributeCommands.js';

describe('DistributeAllowSet', () => {
	const manifest = DistributeAllowSet.manifest();

	it('is a v1 manifest with the strict keys of the queue shape', () => {
		expect(Object.keys(manifest).sort()).toEqual(['entries', 'name', 'v']);
		expect(manifest.v).toBe(1);
		for (const entry of manifest.entries) {
			expect(entry.id).toMatch(/^[a-z0-9-]{1,40}$/);
			expect(Object.keys(entry).every(key => ['id', 'text', 'why', 'stdin'].includes(key))).toBe(true);
		}
	});

	it('has one entry per replicated operation, with the exact templates', () => {
		expect(manifest.entries.map(entry => entry.text)).toEqual([DistributeCommands.registerTemplate(), DistributeCommands.unregisterTemplate()]);
		expect(manifest.entries[0]?.text).toBe('<@flow-apply> register --machine <m:name(dot)> --schema 1 --stdin');
		expect(manifest.entries[1]?.text).toBe('<@flow-apply> unregister --machine <m:name(dot)> --schema 1');
	});

	it('declares stdin only for register', () => {
		expect(manifest.entries[0]?.stdin).toEqual({ format: 'json', chars: ['utf8-text'], max: '4k' });
		expect(manifest.entries[1]?.stdin).toBeUndefined();
	});
});

describe('DistributeCommands', () => {
	it('words match the templates', () => {
		expect(DistributeCommands.registerWords('mac').join(' ')).toBe('<@flow-apply> register --machine mac --schema 1 --stdin');
		expect(DistributeCommands.unregisterWords('mac').join(' ')).toBe('<@flow-apply> unregister --machine mac --schema 1');
	});

	it('refuses a machine name that cannot be replicated, with a fix', () => {
		expect(() => DistributeCommands.registerWords('a b')).toThrow(/cannot be replicated.*Fix:.*workerName/s);
	});
});
