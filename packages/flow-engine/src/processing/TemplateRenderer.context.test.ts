import { describe, expect, it } from 'vitest';

import { TemplateRenderer } from '../processing/TemplateRenderer';
import type { TemplateContext } from '../processing/TemplateRenderer';

describe('TemplateRenderer - context.*', () => {
	const renderer = new TemplateRenderer();

	const baseContext: TemplateContext = {
		inputs: {},
		stepOutputs: new Map(),
		taskMetadata: {},
	};

	it('resolves ${{ context.cwd }} from templateContext.context', () => {
		const ctx: TemplateContext = { ...baseContext, context: { cwd: '/home/user/project' } };
		expect(renderer.render('cd "${{ context.cwd }}"', ctx)).toBe('cd "/home/user/project"');
	});

	it('resolves nested context key', () => {
		const ctx: TemplateContext = { ...baseContext, context: { cwd: 'C:\\foo', name: 'test' } };
		expect(renderer.render('${{ context.name }}', ctx)).toBe('test');
	});

	it('throws on unknown context key', () => {
		const ctx: TemplateContext = { ...baseContext, context: { cwd: '/tmp' } };
		expect(() => renderer.render('${{ context.missing }}', ctx)).toThrow();
	});

	it('throws when context is absent and key is accessed', () => {
		const ctx: TemplateContext = { ...baseContext };
		expect(() => renderer.render('${{ context.cwd }}', ctx)).toThrow();
	});

	it('resolves ${{ context.flowDir }} when the context carries it', () => {
		const ctx: TemplateContext = {
			...baseContext,
			context: { cwd: '/p', flowDir: '/registry/projects/ab/flow/config' },
		};
		expect(renderer.render('${{ context.flowDir }}/flows/lib/x.mjs', ctx)).toBe(
			'/registry/projects/ab/flow/config/flows/lib/x.mjs'
		);
	});

	it.each([
		['a context without flowDir', { ...baseContext, context: { cwd: '/p' } }],
		['no context at all', { ...baseContext }],
	])('fails with an actionable message on ${{ context.flowDir }} with %s', (_label, ctx) => {
		expect(() => renderer.render('${{ context.flowDir }}', ctx as TemplateContext)).toThrow(
			/context\.flowDir is not set for this step.*flow cli update/s
		);
	});

	it('treats {% if context.flowDir %} as false when flowDir is absent (conditions never fail)', () => {
		const ctx: TemplateContext = { ...baseContext, context: { cwd: '/p' } };
		expect(renderer.render('{% if context.flowDir %}has{% else %}none{% endif %}', ctx)).toBe('none');
	});

	it('throws on ${{ context }} with no property', () => {
		const ctx: TemplateContext = { ...baseContext, context: { cwd: '/tmp' } };
		expect(() => renderer.render('${{ context }}', ctx)).toThrow();
	});
});
