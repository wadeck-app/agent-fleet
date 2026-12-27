import { describe, expect, it } from 'vitest';

import {
	type FlowPlugin,
	describeInvalidFlowPlugin,
	extensionPointsOf,
	findExtension,
	isFlowPlugin,
} from './FlowPlugin';

const create = async () => ({ dispose: async () => {} });

describe('isFlowPlugin', () => {
	it('accepts a plugin with one extension', () => {
		expect(isFlowPlugin({ extensions: [{ extensionPoint: 'worker-type', create }] })).toBe(true);
	});

	it('accepts a plugin with two extensions for two points', () => {
		expect(
			isFlowPlugin({
				extensions: [
					{ extensionPoint: 'worker-type', create },
					{ extensionPoint: 'workspace', create },
				],
			})
		).toBe(true);
	});

	it.each([
		['null', null],
		['a string', 'plugin'],
		['no extensions', {}],
		['extensions is not an array', { extensions: { extensionPoint: 'worker-type', create } }],
		['empty extensions', { extensions: [] }],
		['an extension that is null', { extensions: [null] }],
		['no create', { extensions: [{ extensionPoint: 'worker-type' }] }],
		['create is not a function', { extensions: [{ extensionPoint: 'worker-type', create: 'x' }] }],
		['no extension point', { extensions: [{ create }] }],
		['empty extension point', { extensions: [{ extensionPoint: '', create }] }],
		[
			'two extensions for the same point',
			{
				extensions: [
					{ extensionPoint: 'worker-type', create },
					{ extensionPoint: 'worker-type', create },
				],
			},
		],
		['the old single-extension shape', { extensionPoint: 'worker-type', create }],
	])('rejects %s', (_label, value) => {
		expect(isFlowPlugin(value)).toBe(false);
	});
});

describe('describeInvalidFlowPlugin', () => {
	it('names the fix for the old single-extension shape', () => {
		expect(describeInvalidFlowPlugin({ extensionPoint: 'worker-type', create })).toMatch(
			/move extensionPoint\/create into extensions: \[\{ extensionPoint, create \}\]/
		);
	});

	it('names the duplicated point', () => {
		expect(
			describeInvalidFlowPlugin({
				extensions: [
					{ extensionPoint: 'worker-type', create },
					{ extensionPoint: 'worker-type', create },
				],
			})
		).toMatch(/only one extension per extension point.*"worker-type"/);
	});

	it.each([
		['null', null],
		['an empty object', {}],
		['a missing create in the new shape', { extensions: [{ extensionPoint: 'x' }] }],
	])('has nothing specific to add for %s', (_label, value) => {
		expect(describeInvalidFlowPlugin(value)).toBeUndefined();
	});
});

describe('findExtension and extensionPointsOf', () => {
	const plugin: FlowPlugin = {
		extensions: [
			{ extensionPoint: 'worker-type', create },
			{ extensionPoint: 'workspace', create },
		],
	};

	it('finds the extension of a point the plugin serves', () => {
		expect(findExtension(plugin, 'workspace')).toBe(plugin.extensions[1]);
	});

	it('returns undefined for a point the plugin does not serve', () => {
		expect(findExtension(plugin, 'approval')).toBeUndefined();
	});

	it('lists the served points in declaration order', () => {
		expect(extensionPointsOf(plugin)).toEqual(['worker-type', 'workspace']);
	});
});
