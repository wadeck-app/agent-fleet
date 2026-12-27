import * as http from 'node:http';

/**
 * An HTTP server on 127.0.0.1 that logs the Authorization header of every request it receives and answers 200.
 * It is the INDEPENDENT oracle of the sbx contract check: it knows nothing of placeholders or of the credential endpoint,
 * so a proxy that forwards the placeholder cannot be mistaken for one that substituted the real secret.
 */
export class EchoOracle {
	private server: http.Server | undefined;
	private boundPort: number | undefined;
	private seen: string[] = [];

	/** Listens on a free loopback port and returns it. */
	async start(): Promise<number> {
		if (this.server !== undefined) {
			throw new Error('EchoOracle is already started.');
		}
		const server = http.createServer((request, response) => {
			this.seen.push(request.headers.authorization ?? '<none>');
			response.end('ok');
		});
		await new Promise<void>((resolve, reject) => {
			server.once('error', reject);
			server.listen(0, '127.0.0.1', resolve);
		});
		this.server = server;
		const address = server.address();
		if (address === null || typeof address === 'string') {
			throw new Error('EchoOracle got no TCP address.');
		}
		this.boundPort = address.port;
		return address.port;
	}

	get port(): number {
		if (this.boundPort === undefined) {
			throw new Error('EchoOracle is not started: call start() first.');
		}
		return this.boundPort;
	}

	/** Every Authorization header received since the last clear(), `<none>` for a request without one. */
	authorizations(): readonly string[] {
		return this.seen;
	}

	lastAuthorization(): string | undefined {
		return this.seen.at(-1);
	}

	clear(): void {
		this.seen = [];
	}

	async stop(): Promise<void> {
		const server = this.server;
		this.server = undefined;
		this.boundPort = undefined;
		if (server === undefined) {
			return;
		}
		server.closeAllConnections();
		await new Promise<void>(resolve => server.close(() => resolve()));
	}
}
