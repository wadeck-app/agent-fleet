import * as http from 'node:http';
import { describe, expect, it } from 'vitest';

import { EchoOracle } from './EchoOracle';

function get(port: number, authorization?: string): Promise<number> {
	return new Promise((resolve, reject) => {
		const request = http.get(
			{ host: '127.0.0.1', port, path: '/x', headers: authorization === undefined ? {} : { authorization } },
			response => {
				response.resume();
				resolve(response.statusCode ?? 0);
			}
		);
		request.on('error', reject);
	});
}

describe('EchoOracle', () => {
	it('logs the Authorization header it receives, "<none>" when absent, and forgets on clear()', async ({
		onTestFinished,
	}) => {
		const oracle = new EchoOracle();
		const port = await oracle.start();
		onTestFinished(() => oracle.stop());
		expect(port).toBeGreaterThan(0);

		expect(await get(port, 'Bearer abc')).toBe(200);
		expect(await get(port)).toBe(200);
		expect(oracle.authorizations()).toEqual(['Bearer abc', '<none>']);
		expect(oracle.lastAuthorization()).toBe('<none>');

		oracle.clear();
		expect(oracle.authorizations()).toEqual([]);
		expect(oracle.lastAuthorization()).toBeUndefined();
	});

	it('refuses a second start and a port read before start, and stop() frees the port', async () => {
		const oracle = new EchoOracle();
		expect(() => oracle.port).toThrow('not started');
		const port = await oracle.start();
		await expect(oracle.start()).rejects.toThrow('already started');
		await oracle.stop();
		await expect(get(port)).rejects.toThrow();
	});
});
