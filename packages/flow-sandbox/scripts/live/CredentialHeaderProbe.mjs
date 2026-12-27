#!/usr/bin/env node

/**
 * GATED live probe: does the sbx proxy substitute a custom-secret placeholder in a plain HTTP GET, for the
 * `Authorization: Bearer` header and for a custom header, towards `host.docker.internal` and `localhost`?
 * Never part of `npm test`, `npm run check` or CI. Sibling of BridgeTokenProbe.mjs (WebSocket upgrade, custom header).
 *
 * It creates ONE sandbox `flow-sbx-ch-<hex>`, allows `localhost:<port>` only (the rule flow opens), stores ONE
 * custom secret with hosts [localhost, host.docker.internal] (like SandboxCredentialAccess), and runs a plain node:http
 * server on 127.0.0.1 that records the headers it receives. From the VM, curl (proxy env of the VM untouched) sends the
 * placeholder in (a) Authorization: Bearer, (b) X-Flow-Credential-Token, (c) nothing (control), to both hosts.
 * Everything is removed in a `finally`.
 *
 * Usage (repository root): SBX_LIVE=1 node --import tsx packages/flow-sandbox/scripts/live/CredentialHeaderProbe.mjs
 * Env: SBX_LIVE=1 (required), CH_IMAGE (default flow-sandbox:m9), CH_OUTPUT (JSON evidence file, optional).
 * Exit code: 0 probe ran (a "no" is a RESULT), 1 error, 2 refused.
 */
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';

import { PrivateSecretFile } from '../../src/secret-files/PrivateSecretFile.ts';
import { SbxCliRuntime } from '../../src/sbx/SbxCliRuntime.ts';

if (process.env.SBX_LIVE !== '1') {
	console.error(
		'CredentialHeaderProbe refused to run: set SBX_LIVE=1 to confirm that you want to create a real sandbox.'
	);
	process.exit(2);
}
if (process.env.SBX_MOCK_PATH) {
	console.error('CredentialHeaderProbe refused to run: SBX_MOCK_PATH is set, the result would not be live.');
	process.exit(2);
}

const suffix = randomBytes(3).toString('hex');
const sandbox = `flow-sbx-ch-${suffix}`;
const image = process.env.CH_IMAGE ?? 'flow-sandbox:m9';
const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), `flow-ch-${suffix}-`)));
const workspace = path.join(root, 'ws');
const meta = path.join(root, 'ws.meta');
const secretsDirectory = path.join(root, 'secrets');
for (const directory of [workspace, meta, secretsDirectory]) fs.mkdirSync(directory);

const realSecret = randomBytes(24).toString('hex');
const placeholder = `kkph${randomBytes(16).toString('hex')}`;
const runtime = new SbxCliRuntime();

// Key: `<channel>-<hostLabel>` taken from the request path.
const received = new Map();
const server = createServer((request, response) => {
	const key = (request.url ?? '').replace(/^\//, '');
	received.set(key, {
		authorization: request.headers['authorization'],
		custom: request.headers['x-flow-credential-token'],
	});
	response.end('ok');
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const port = server.address().port;

const classify = value => {
	if (value === undefined) return 'absent';
	if (value.includes(realSecret)) return 'real';
	if (value.includes(placeholder)) return 'placeholder';
	return `other(${value.length})`;
};

const evidence = { sandbox, image, port, sbx: undefined, rows: [] };
let created = false;
try {
	console.log(`creating ${sandbox} from ${image}`);
	await runtime.create({
		name: sandbox,
		agent: 'claude',
		mounts: [{ hostPath: workspace }, { hostPath: meta }],
		cpus: 2,
		memory: '2g',
		image,
		pull: 'never',
	});
	created = true;
	// Exactly the rule flow opens (SandboxNetworkRules.resourcesFor): `localhost:<port>` only, never host.docker.internal:<port>.
	await runtime.allowNetwork({ sandbox, resources: [`localhost:${port}`] });
	const secretFile = PrivateSecretFile.create(secretsDirectory, realSecret);
	await runtime.setSecret({
		sandbox,
		hosts: ['localhost', 'host.docker.internal'],
		// Like SandboxCredentialAccess: sbx 0.55.0 substitutes only with an explicit header.
		header: 'Authorization',
		envVar: 'FLOW_CREDENTIAL_TOKEN',
		placeholder,
		valueCommand: secretFile.valueCommand(),
	});

	const environment = await runtime.exec({
		sandbox,
		command: [
			'bash',
			'-c',
			'env | grep -i -E "proxy" | sort; echo "FLOW_CREDENTIAL_TOKEN set: ${FLOW_CREDENTIAL_TOKEN:+yes}"; [ "$FLOW_CREDENTIAL_TOKEN" = "' +
				placeholder +
				'" ] && echo "env var equals placeholder"',
		],
	});
	console.log(`[vm env]\n${environment.stdout}`);
	evidence.vmEnvironment = environment.stdout;

	const channels = {
		authorization: `-H "Authorization: Bearer ${placeholder}"`,
		custom: `-H "X-Flow-Credential-Token: ${placeholder}"`,
		control: '',
	};
	const hosts = { dockerInternal: 'host.docker.internal', localhost: 'localhost' };
	const curlCodes = {};
	for (const [channel, headerArgument] of Object.entries(channels)) {
		for (const [label, host] of Object.entries(hosts)) {
			const key = `${channel}-${label}`;
			const curl = await runtime.exec({
				sandbox,
				command: [
					'bash',
					'-c',
					`curl -s -m 15 -o /dev/null -w '%{http_code}' ${headerArgument} http://${host}:${port}/${key}; echo " exit=$?"`,
				],
				signal: AbortSignal.timeout(45_000),
			});
			curlCodes[key] = curl.stdout.trim();
			console.log(`[${key}] vm curl: ${curlCodes[key]}`);
		}
	}

	console.log(
		'\nVerdict (substituted: yes = host received the real secret, no = placeholder text, unreachable = no request reached the host)'
	);
	console.log('channel        | host.docker.internal | localhost');
	for (const channel of Object.keys(channels)) {
		const cells = Object.keys(hosts).map(label => {
			const key = `${channel}-${label}`;
			const record = received.get(key);
			if (!record) return { text: 'unreachable', detail: curlCodes[key] };
			const header = channel === 'custom' ? record.custom : record.authorization;
			const state = classify(header);
			const text =
				channel === 'control'
					? `n/a (auth=${classify(record.authorization)}, custom=${classify(record.custom)})`
					: state === 'real'
						? 'yes'
						: state === 'placeholder'
							? 'no'
							: state;
			return { text, detail: curlCodes[key] };
		});
		evidence.rows.push({ channel, cells });
		console.log(`${channel.padEnd(14)} | ${cells[0].text.padEnd(20)} | ${cells[1].text}`);
	}
} catch (error) {
	console.error(`CredentialHeaderProbe failed: ${error instanceof Error ? error.message : String(error)}`);
	process.exitCode = 1;
} finally {
	server.close();
	if (created) {
		try {
			await runtime.remove(sandbox);
			console.log(`removed ${sandbox}`);
		} catch (error) {
			console.error(
				`could not remove ${sandbox}: ${error instanceof Error ? error.message : String(error)}. Run: sbx rm ${sandbox}`
			);
			process.exitCode = 1;
		}
	}
	fs.rmSync(root, { recursive: true, force: true });
	if (process.env.CH_OUTPUT) fs.writeFileSync(process.env.CH_OUTPUT, JSON.stringify(evidence, null, 2));
}
