#!/usr/bin/env node

/**
 * GATED live contract check of the sbx features flow-sandbox relies on (version, `settings get`, create with a template and two
 * mounts, sandbox-scoped rule, exec, `secret set-custom` registration as the wrapper does it, `secret ls`) and, last, an
 * INDEPENDENT oracle: an echo HTTP server in this process logs the Authorization header that a curl run in the VM delivers over
 * plain HTTP; it must see the real secret, not the placeholder. Run it for a new sbx version BEFORE adding that version to
 * SUPPORTED_SBX_VERSIONS (src/sbx/PinnedSbxVersion.ts). Never part of `npm test`, `npm run check` or CI.
 *
 * It creates ONE sandbox (`flow-sbx-contract-<hex>`, a fresh name: `sbx rm` keeps the secrets of a removed sandbox), a sandbox-scoped
 * rule and secret, and removes all of it in a `finally`. It never changes a setting or a machine-wide policy. It needs a running
 * sbx (signed in) and the flow-sandbox image loaded as a local template (default flow-sandbox:m9; see image/build-image.mjs).
 *
 * Usage (from the repository root):
 *   SBX_LIVE=1 node --import tsx packages/flow-sandbox/scripts/live/SbxContractCheck.mjs [--image flow-sandbox:m9]
 *
 * Env:
 *   SBX_LIVE=1        required; without it the script refuses to run.
 *   SBX_PATH          sbx executable when it is not in the default install directory.
 *   CONTRACT_IMAGE    template image (same as --image; the option wins).
 *
 * Exit code: 0 every check passed, 1 a check failed, 2 refused to run.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { EchoOracle } from '../../src/sbx-contract/EchoOracle.ts';
import { PrivateSecretFile } from '../../src/secret-files/PrivateSecretFile.ts';
import { SbxCliRuntime } from '../../src/sbx/SbxCliRuntime.ts';
import { SbxContractCheck } from '../../src/sbx-contract/SbxContractCheck.ts';
import { requireDefaultSbxPath } from './DefaultSbxPath.mjs';

function refuse(message) {
	console.error(`SbxContractCheck refused to run: ${message}`);
	process.exit(2);
}

if (process.env.SBX_LIVE !== '1') {
	refuse('set SBX_LIVE=1 to confirm that you want to create and remove a real sandbox on this machine.');
}
if (process.env.SBX_MOCK_PATH) {
	refuse(
		'SBX_MOCK_PATH is set, so the result would not be live. Unset it: this check only means something against the real sbx.'
	);
}

let image;
let sbxPath;
try {
	image = SbxContractCheck.parseImage(process.argv.slice(2), process.env);
	sbxPath = requireDefaultSbxPath();
} catch (error) {
	refuse(error instanceof Error ? error.message : String(error));
}

/** `sbx secret ls` without blocking the event loop: the echo server lives in this process and must answer the VM. */
function secretList() {
	return new Promise((resolve, reject) => {
		const child = spawn(sbxPath, ['secret', 'ls'], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
		let stdout = '';
		let stderr = '';
		child.stdout.on('data', chunk => (stdout += chunk));
		child.stderr.on('data', chunk => (stderr += chunk));
		child.on('error', reject);
		child.on('close', code =>
			code === 0 ? resolve(stdout) : reject(new Error(`sbx secret ls exited with ${code}: ${stderr.trim()}`))
		);
	});
}

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'flow-sbx-contract-'));
const workspace = path.join(root, 'ws');
const meta = path.join(root, 'ws.meta');
fs.mkdirSync(workspace);
fs.mkdirSync(meta);
const oracle = new EchoOracle();
let secretFile;
let headerRetried = false;
let results = [];
try {
	await oracle.start();
	secretFile = PrivateSecretFile.create(root, `CONTRACT-REAL-SECRET-${Date.now()}`);
	const runtime = new SbxCliRuntime({
		binaryPath: sbxPath,
		log: {
			// SbxCliRuntime.setSecret says this once when it falls back to registering without --header.
			info: message => {
				if (message.includes('does not accept --header')) headerRetried = true;
				// The per-attempt spawn diagnostic (FLOW-62) is far too long for a contract report.
				if (!message.startsWith('sbx secret set-custom spawn:')) console.log(`INFO  ${message}`);
			},
			warn: message => console.log(`WARN  ${message}`),
		},
	});
	console.log(`sbx ${sbxPath}, image ${image}, oracle on 127.0.0.1:${oracle.port}`);
	const secretValue = fs.readFileSync(secretFile.filePath, 'utf8');
	results = await new SbxContractCheck({
		sbx: runtime,
		oracle,
		secretList,
		headerWasRetried: () => headerRetried,
		image,
		mounts: [{ hostPath: workspace }, { hostPath: meta }],
		secret: { value: secretValue, valueCommand: secretFile.valueCommand() },
		log: console.log,
	}).run();
} catch (error) {
	console.log(`FAIL  setup: ${error instanceof Error ? error.message : String(error)}`);
	results = [{ name: 'setup', ok: false, detail: 'see above' }];
} finally {
	await oracle.stop();
	secretFile?.dispose();
	fs.rmSync(root, { recursive: true, force: true });
}

const summary = SbxContractCheck.summarize(results);
console.log(summary.line);
process.exit(summary.ok ? 0 : 1);
