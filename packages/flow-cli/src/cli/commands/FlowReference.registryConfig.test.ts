/**
 * `flow run <flowId>` also finds the id in `<registry>/projects/<id>/flow/config/flows.yml` (flows kept outside the repository),
 * next to the project's own `.flow/flows.yml`. A throwaway registry only (RegisteredProjectFixture): the real one is never read.
 */
import * as yaml from 'js-yaml';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { RegisteredProjectFixture } from '../../test-utils/RegisteredProjectFixture';
import { resolveFlowReference } from './FlowReference';

const FLOW = { name: 'x', steps: [{ id: 's', script: 'echo SECRET_VALUE' }] };

describe('resolveFlowReference: flows.yml of the registry config folder', () => {
	let fixture: RegisteredProjectFixture;
	let root: string;
	let projectId: string;
	let projectFile: string;
	let registryFile: string;
	let configDir: string;

	beforeEach(async () => {
		fixture = new RegisteredProjectFixture();
		const project = await fixture.register('alpha');
		root = project.folder!;
		projectId = project.id;
		projectFile = path.join(root, '.flow', 'flows.yml');
		registryFile = path.join(fixture.registryDir, 'projects', projectId, 'flow', 'config', 'flows.yml');
		configDir = path.join(fixture.root, 'config');
	});
	afterEach(() => {
		fixture.dispose();
	});

	function write(file: string, content: unknown): void {
		fs.mkdirSync(path.dirname(file), { recursive: true });
		fs.writeFileSync(file, typeof content === 'string' ? content : yaml.dump(content));
	}
	const entries = (...ids: string[]) => Object.fromEntries(ids.map(id => [id, FLOW]));
	const resolve = (ref: string, extra: { projectRef?: string; cwd?: string } = {}) =>
		resolveFlowReference(ref, extra.cwd ?? root, {
			env: fixture.env(),
			configDir,
			...(extra.projectRef === undefined ? {} : { projectRef: extra.projectRef }),
		}) as { kind: string; flowFile?: string; error?: string };

	it('serves an id declared only in the registry config flows.yml, from that file', () => {
		write(registryFile, entries('factory-flow'));

		expect(resolve('factory-flow')).toEqual({
			kind: 'registered',
			flowFile: registryFile,
			flowId: 'factory-flow',
			flowVersion: undefined,
		});
	});

	it('keeps serving an id declared only in the repository .flow/flows.yml from that file, even with a registry file', () => {
		write(projectFile, entries('repo-flow'));
		write(registryFile, entries('factory-flow'));

		expect(resolve('repo-flow')).toMatchObject({ kind: 'registered', flowFile: projectFile });
	});

	it('pins a version of a registry-config flow', () => {
		write(registryFile, entries('factory-flow'));

		expect(resolve('factory-flow@1.2.0')).toMatchObject({
			kind: 'registered',
			flowFile: registryFile,
			flowVersion: '1.2.0',
		});
	});

	it('finds an id that the registry flows.yml reaches through includes: resolved against ITS directory', () => {
		write(path.join(path.dirname(registryFile), 'shared', 'common.yml'), entries('included-flow'));
		write(registryFile, { includes: ['shared/common.yml'], ...entries('own-flow') });

		expect(resolve('included-flow')).toMatchObject({ kind: 'registered', flowFile: registryFile });
		expect(resolve('own-flow')).toMatchObject({ kind: 'registered', flowFile: registryFile });
	});

	it('refuses an id declared in both files, naming both and what to do', () => {
		write(projectFile, entries('twice'));
		write(registryFile, entries('twice'));

		const result = resolve('twice');

		expect(result.kind).toBe('error');
		expect(result.error).toContain('"twice" is declared in both');
		expect(result.error).toContain(projectFile);
		expect(result.error).toContain(registryFile);
		expect(result.error).toContain('Remove it from one of them');
		expect(result.error).not.toContain('SECRET_VALUE');
	});

	it('an id declared in both is refused through an include too', () => {
		write(path.join(root, '.flow', 'common.yml'), entries('twice'));
		write(projectFile, { includes: ['common.yml'] });
		write(registryFile, entries('twice'));

		expect(resolve('twice').error).toContain('is declared in both');
	});

	it('an id in neither file still goes to the project file (snapshots of earlier runs, else the unregistered refusal)', () => {
		write(registryFile, entries('factory-flow'));

		const result = resolve('ghost');

		expect(result.kind).toBe('error');
		// Both files' ids are listed, never their content
		expect(result.error).toMatch(/Registered flows: factory-flow\./);
		expect(result.error).not.toContain('SECRET_VALUE');
	});

	it('lists the ids of both files when an id is unknown', () => {
		write(projectFile, entries('repo-flow'));
		write(registryFile, entries('factory-flow'));

		expect(resolve('ghost').error).toContain('Registered flows: repo-flow, factory-flow.');
	});

	it('without the registry file everything is as before', () => {
		write(projectFile, entries('repo-flow'));

		expect(resolve('repo-flow')).toMatchObject({ kind: 'registered', flowFile: projectFile });
		expect(resolve('ghost').error).toContain('Registered flows: repo-flow.');
	});

	it('reads the registry of the project named with --project, whatever the working directory', async () => {
		const beta = await fixture.register('beta');
		const betaFile = path.join(fixture.registryDir, 'projects', beta.id, 'flow', 'config', 'flows.yml');
		write(betaFile, entries('beta-flow'));
		const elsewhere = fixture.makeFolder('elsewhere');

		expect(resolve('beta-flow', { projectRef: 'beta', cwd: elsewhere })).toMatchObject({
			kind: 'registered',
			flowFile: betaFile,
		});
		// alpha's registry does not hold it
		expect(resolve('beta-flow', { projectRef: 'alpha', cwd: elsewhere }).error).toContain('No registered flow');
	});

	it('refuses, naming the file, a registry flows.yml that cannot be read (the duplicate check needs it)', () => {
		write(projectFile, entries('repo-flow'));
		write(registryFile, 'a: [unclosed');

		const result = resolve('repo-flow');

		expect(result.kind).toBe('error');
		expect(result.error).toContain(registryFile);
		expect(result.error).toContain('cannot be read as a flow registry');
	});

	it('leaves an unreadable project .flow/flows.yml to the daemon, as before', () => {
		write(projectFile, 'a: [unclosed');
		write(registryFile, entries('factory-flow'));

		expect(resolve('factory-flow')).toMatchObject({ kind: 'registered', flowFile: projectFile });
	});
});
