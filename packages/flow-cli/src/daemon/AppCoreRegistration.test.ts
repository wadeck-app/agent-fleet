import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { type AppCoreDiagnostic, registerWithAppCore } from './AppCoreRegistration.js';

const sdk = vi.hoisted(() => ({
	registerModule: vi.fn(),
	describeRegistration: vi.fn(),
	describeRegistrationFailure: vi.fn(),
}));
vi.mock('@wadeck-app/app-core-sdk/register', () => sdk);

let lines: AppCoreDiagnostic[];
const log = (entry: AppCoreDiagnostic): void => {
	lines.push(entry);
};

beforeEach(() => {
	lines = [];
});

describe('registerWithAppCore', () => {
	it('registers the module under the id "flow" with the given manifest and logs what app-core answered', async () => {
		const outcome = { status: 'registered', port: 4850 };
		sdk.registerModule.mockResolvedValue(outcome);
		sdk.describeRegistration.mockReturnValue('app-core: module "flow" registered on port 4850');

		await registerWithAppCore('/abs/manifest.json', log, 'flow');

		expect(sdk.registerModule).toHaveBeenCalledWith({ id: 'flow', manifestPath: '/abs/manifest.json' });
		expect(sdk.describeRegistration).toHaveBeenCalledWith(outcome, 'flow');
		expect(lines).toEqual([
			{
				level: 'info',
				source: 'AppCoreRegistration',
				message: 'app-core: module "flow" registered on port 4850',
			},
		]);
	});

	it('registers another module under ITS id, not the flow one (flow-chart is registered by the same function)', async () => {
		sdk.registerModule.mockResolvedValue({ status: 'registered', port: 4850 });
		sdk.describeRegistration.mockReturnValue('registered');

		await registerWithAppCore('/abs/chart/manifest.json', log, 'flow-chart');

		expect(sdk.registerModule).toHaveBeenCalledWith({ id: 'flow-chart', manifestPath: '/abs/chart/manifest.json' });
		expect(sdk.describeRegistration).toHaveBeenCalledWith({ status: 'registered', port: 4850 }, 'flow-chart');
	});

	it.each(['deferred', 'skipped'])(
		'logs %s (app-core not running or not installed) as information: it is a normal state, but never silent',
		async status => {
			sdk.registerModule.mockResolvedValue({ status });
			sdk.describeRegistration.mockReturnValue(`app-core: ${status}`);

			await registerWithAppCore('/abs/manifest.json', log, 'flow');

			expect(lines).toEqual([{ level: 'info', source: 'AppCoreRegistration', message: `app-core: ${status}` }]);
		}
	);

	it("logs app-core's own reason as an error when it refuses the module", async () => {
		sdk.registerModule.mockResolvedValue({
			status: 'refused',
			port: 4850,
			httpStatus: 400,
			reason: 'bad manifest',
		});
		sdk.describeRegistration.mockReturnValue('app-core refused module "flow" (HTTP 400): bad manifest');

		await registerWithAppCore('/abs/manifest.json', log, 'flow');

		expect(lines).toEqual([
			{
				level: 'error',
				source: 'AppCoreRegistration',
				message: 'app-core refused module "flow" (HTTP 400): bad manifest',
			},
		]);
	});

	it('logs the failure as an error and does not throw when the SDK rejects (invalid APP_CORE_PORT, missing manifest)', async () => {
		sdk.registerModule.mockRejectedValue(new Error('APP_CORE_PORT "abc" is not a port'));
		sdk.describeRegistrationFailure.mockReturnValue(
			'app-core: could not register: APP_CORE_PORT "abc" is not a port'
		);

		await expect(registerWithAppCore('/abs/manifest.json', log, 'flow')).resolves.toBeUndefined();

		expect(lines).toEqual([
			{
				level: 'error',
				source: 'AppCoreRegistration',
				message: 'app-core: could not register: APP_CORE_PORT "abc" is not a port',
			},
		]);
	});

	it('does not throw either when the diagnostic sink itself throws', async () => {
		sdk.registerModule.mockResolvedValue({ status: 'registered', port: 1 });
		sdk.describeRegistration.mockReturnValue('ok');

		await expect(
			registerWithAppCore(
				'/abs/manifest.json',
				() => {
					throw new Error('disk full');
				},
				'flow'
			)
		).resolves.toBeUndefined();
	});
});

describe('registerWithAppCore with a stage folder (packaged install)', () => {
	let root: string;
	let manifest: string;
	let stageInto: string;

	beforeEach(() => {
		root = fs.mkdtempSync(path.join(os.tmpdir(), 'flow-register-staged-'));
		fs.mkdirSync(path.join(root, 'package', 'app-module'), { recursive: true });
		manifest = path.join(root, 'package', 'app-module', 'manifest.json');
		fs.writeFileSync(manifest, JSON.stringify({ id: 'flow', version: '2.0.0' }));
		stageInto = path.join(root, 'config', 'app-module', 'flow');
		sdk.registerModule.mockReset();
		sdk.describeRegistration.mockReturnValue('registered');
	});

	afterEach(() => {
		fs.rmSync(root, { recursive: true, force: true });
	});

	it('registers the COPY, never the package folder, and prunes the older copies once app-core accepted it', async () => {
		fs.mkdirSync(path.join(stageInto, '1.0.0'), { recursive: true });
		sdk.registerModule.mockResolvedValue({ status: 'registered', port: 4850 });

		await registerWithAppCore(manifest, log, 'flow', stageInto);

		const expected = path.join(stageInto, '2.0.0', 'manifest.json');
		expect(sdk.registerModule).toHaveBeenCalledWith({ id: 'flow', manifestPath: expected });
		expect(fs.readdirSync(stageInto)).toEqual(['2.0.0']);
	});

	it('keeps the older copies when app-core refuses the registration (it may still serve one of them)', async () => {
		fs.mkdirSync(path.join(stageInto, '1.0.0'), { recursive: true });
		sdk.registerModule.mockResolvedValue({ status: 'refused', reason: 'x' });

		await registerWithAppCore(manifest, log, 'flow', stageInto);

		expect(fs.readdirSync(stageInto).sort()).toEqual(['1.0.0', '2.0.0']);
	});

	it('does NOT register the package folder when the copy fails: an error says so, nothing is silently downgraded', async () => {
		fs.writeFileSync(manifest, JSON.stringify({ id: 'flow' }));

		await registerWithAppCore(manifest, log, 'flow', stageInto);

		expect(sdk.registerModule).not.toHaveBeenCalled();
		expect(lines).toHaveLength(1);
		expect(lines[0]?.level).toBe('error');
		expect(lines[0]?.message).toContain('"flow" NOT registered with app-core');
		expect(lines[0]?.message).toContain('no usable "version"');
	});
});
