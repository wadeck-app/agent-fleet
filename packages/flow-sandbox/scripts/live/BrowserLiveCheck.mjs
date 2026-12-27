/**
 * GATED live check of the browser of the image (`flow-sandbox:m9`: agent-browser + Chrome): ONE throwaway sandbox
 * `flow-sbx-live-browser-<random>`, removed with its temporary tree in a `finally`. Never part of `npm test`, `npm run check` or CI.
 * Makes no model call, passes no secret, changes no setting or policy. One sandbox, sequential steps, no loop, no stress.
 *
 * Part 1 (always): a tiny node http server written in the VM (heading, button #b that sets the text of #out to "clicked ok") listens on
 * 127.0.0.1:4173 (bounded wait, 20 s). Then `agent-browser open <url>`, `snapshot`, `click "#b"`, `get text "#out"`, `screenshot`.
 * Asserts: open exit 0 and its output has the page title; the snapshot has the heading text and the button; `get text "#out"` is
 * `clicked ok` (surrounding whitespace trimmed); the screenshot exists, starts with the PNG magic (89 50 4e 47) and is > 1000 bytes.
 * Prints the cold open duration and the screenshot size. A refused subcommand fails with the full stdout/stderr of that command.
 *
 * Part 2 (only when BROWSER_APP_COMMAND is set): the command is a PARAMETER, run with `bash -lc` in BROWSER_APP_DIR (mounted
 * read-write as the workspace) in the background, output in /tmp/app-command.log of the VM. Waits up to BROWSER_APP_READY_SECONDS
 * for BROWSER_APP_URL to answer HTTP 200 (else fails with the last 40 lines of the output file), then `open`, `snapshot` and
 * `screenshot /tmp/app.png`; asserts a non-empty open output (title), BROWSER_APP_SELECTOR in the snapshot text when given, and the
 * PNG magic + size > 1000. The command may write into the mounted directory (read-write): use a disposable checkout.
 *
 * Usage (repository root): SBX_LIVE=1 node --import tsx packages/flow-sandbox/scripts/live/BrowserLiveCheck.mjs
 * Env:
 *   SBX_LIVE=1                  required (and SBX_MOCK_PATH must be unset)
 *   SBX_PATH                    sbx executable; default via DefaultSbxPath.mjs
 *   BROWSER_IMAGE               default flow-sandbox:m9
 *   BROWSER_OUTPUT              JSON evidence file, default .claude/temp/browser/live-results.json
 *   BROWSER_APP_COMMAND         enables part 2: shell command line run with `bash -lc` in the app directory, in the background
 *   BROWSER_APP_DIR             absolute host directory, required with BROWSER_APP_COMMAND (mounted read-write as the workspace)
 *   BROWSER_APP_URL             required with BROWSER_APP_COMMAND, e.g. http://127.0.0.1:4871/
 *   BROWSER_APP_READY_SECONDS   default 60
 *   BROWSER_APP_SELECTOR        optional text that must appear in the snapshot (else the open output, the title, must be non-empty)
 *   BROWSER_APP_SCREENSHOT_OUT  optional host path: the PNG is written to the mounted `.meta/outputs` of the sandbox and copied from there
 * Exit code: 0 all assertions passed, 1 one failed, 2 refused to run.
 */
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { PathTranslator } from '../../src/workspace/PathTranslator.ts';
import { SbxCliRuntime } from '../../src/sbx/SbxCliRuntime.ts';
import { defaultSbxPath } from './DefaultSbxPath.mjs';

function refuse(message) {
	console.error(`BrowserLiveCheck refused to run: ${message}`);
	process.exit(2);
}
if (process.env.SBX_LIVE !== '1')
	refuse('set SBX_LIVE=1 to confirm that you want to create and remove a real sandbox.');
if (process.env.SBX_MOCK_PATH) refuse('SBX_MOCK_PATH is set, the result would not be live.');

const image = process.env.BROWSER_IMAGE ?? 'flow-sandbox:m9';
const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');
const outputFile =
	process.env.BROWSER_OUTPUT ?? path.join(repositoryRoot, '.claude', 'temp', 'browser', 'live-results.json');
const appCommand = process.env.BROWSER_APP_COMMAND;
const appDir = process.env.BROWSER_APP_DIR;
const appUrl = process.env.BROWSER_APP_URL;
const appSelector = process.env.BROWSER_APP_SELECTOR;
const screenshotOut = process.env.BROWSER_APP_SCREENSHOT_OUT;
const readySeconds = Number(process.env.BROWSER_APP_READY_SECONDS ?? '60');
if (appCommand) {
	if (!appDir || !path.isAbsolute(appDir) || !fs.existsSync(appDir)) {
		refuse('BROWSER_APP_COMMAND needs BROWSER_APP_DIR, an absolute path of an existing host directory.');
	}
	if (!appUrl) refuse('BROWSER_APP_COMMAND needs BROWSER_APP_URL (e.g. http://127.0.0.1:4871/).');
	if (!Number.isFinite(readySeconds) || readySeconds <= 0) {
		refuse('BROWSER_APP_READY_SECONDS must be a positive number.');
	}
}

const sbxPath = defaultSbxPath();
const suffix = randomBytes(3).toString('hex');
const sandbox = `flow-sbx-live-browser-${suffix}`;
const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), `flow-sbx-browser-${suffix}-`)));
const meta = path.join(root, 'ws.meta');
const workspace = appCommand ? fs.realpathSync(appDir) : path.join(root, 'ws');
if (!appCommand) fs.mkdirSync(workspace);
fs.mkdirSync(path.join(meta, 'outputs'), { recursive: true });

const runtime = new SbxCliRuntime(sbxPath ? { binaryPath: sbxPath } : undefined);
const translator = new PathTranslator({ workspaceDir: workspace, workspaceMetaDir: meta, platform: process.platform });
const evidence = { startedAt: new Date().toISOString(), image, sandbox, assertions: [], timings: {}, notes: [] };
let failed = false;

function expect(name, condition, detail) {
	evidence.assertions.push({ name, ok: Boolean(condition), ...(condition ? {} : { detail }) });
	console.log(`${condition ? 'PASS' : 'FAIL'} ${name}`);
	if (!condition) {
		failed = true;
		console.error(`  ${detail}`);
		throw new Error(`assertion failed: ${name}`);
	}
}

/** Runs a bash script (stdin) in the VM as the agent user, in the workspace. */
async function vm(script) {
	return runtime.exec({
		sandbox,
		command: ['bash', '-s'],
		stdin: script,
		cwd: translator.toSandbox(workspace, 'cwd'),
	});
}

function full(label, result) {
	return `${label} exit ${result.exitCode}\n--- stdout ---\n${result.stdout}\n--- stderr ---\n${result.stderr}`;
}

/** One agent-browser invocation; a non-zero exit (refused subcommand included) fails with the full output. */
async function browser(label, args) {
	const quoted = args.map(argument => `'${argument.replaceAll("'", "'\\''")}'`).join(' ');
	const result = await vm(`agent-browser ${quoted}`);
	evidence[label] = { args, exitCode: result.exitCode, stdout: result.stdout, stderr: result.stderr };
	expect(`agent-browser ${args[0]} succeeded`, result.exitCode === 0, full(`agent-browser ${quoted}`, result));
	return result;
}

async function expectPng(label, file) {
	const result = await vm(
		`test -f '${file}' || { echo missing; exit 3; }\n` +
			`echo "magic=$(head -c 4 '${file}' | od -An -tx1 | tr -d ' \\n')"\n` +
			`echo "size=$(stat -c %s '${file}')"`
	);
	const magic = /magic=(\w+)/.exec(result.stdout)?.[1];
	const size = Number(/size=(\d+)/.exec(result.stdout)?.[1] ?? '0');
	expect(`${label}: PNG magic`, result.exitCode === 0 && magic === '89504e47', full(`probe of ${file}`, result));
	expect(`${label}: size > 1000 bytes`, size > 1000, `size ${size} for ${file}`);
	console.log(`${label}: screenshot ${size} bytes`);
	return size;
}

/** Waits (bounded, in the VM) until the URL answers HTTP 200; on timeout the result carries the last 40 lines of the log file. */
async function waitForUrl(url, seconds, logFile) {
	const result = await vm(`
deadline=$(( $(date +%s) + ${Math.ceil(seconds)} ))
code=none
while [ "$(date +%s)" -lt "$deadline" ]; do
  code=$(node --input-type=module --eval "try { const r = await fetch(process.argv[1], { signal: AbortSignal.timeout(2000) }); console.log(r.status) } catch { console.log('down') }" '${url}')
  if [ "$code" = "200" ]; then echo "ready status=$code"; exit 0; fi
  sleep 1
done
echo "NOT READY after ${Math.ceil(seconds)} s: ${url} (last status: $code)"
echo "--- last 40 lines of ${logFile} ---"
tail -n 40 '${logFile}' 2>&1
exit 4`);
	return { ok: result.exitCode === 0, result };
}

try {
	console.log(`sandbox ${sandbox}, image ${image}, part 2: ${appCommand ? 'yes' : 'no'}`);
	const created = Date.now();
	await runtime.create({
		name: sandbox,
		agent: 'shell',
		image,
		pull: 'never',
		mounts: [{ hostPath: workspace }, { hostPath: meta }],
		cpus: 2,
		memory: '2g',
	});
	evidence.timings.createMs = Date.now() - created;
	console.log(`created in ${evidence.timings.createMs} ms`);

	// Part 1: a page served from the VM itself.
	const serverSource = `
const http = require('node:http');
const page = '<!doctype html><html><head><title>Browser Live Title</title></head><body><h1>Browser Live Heading</h1>' +
  '<button id="b" onclick="document.getElementById(\\'out\\').textContent=\\'clicked ok\\'">Press me</button><p id="out"></p></body></html>';
http.createServer((request, response) => { response.writeHead(200, { 'content-type': 'text/html' }); response.end(page); }).listen(4173, '127.0.0.1');
`;
	const started = await vm(
		`cat > /tmp/browser-live-server.js <<'SERVER_EOF'\n${serverSource}\nSERVER_EOF\n` +
			`nohup node /tmp/browser-live-server.js > /tmp/browser-live-server.log 2>&1 < /dev/null &\necho started`
	);
	expect('part 1: test server started', started.exitCode === 0, full('server start', started));
	const ready1 = await waitForUrl('http://127.0.0.1:4173/', 20, '/tmp/browser-live-server.log');
	expect('part 1: test server answers 200 within 20 s', ready1.ok, full('wait', ready1.result));

	const openStarted = Date.now();
	const opened = await browser('open', ['open', 'http://127.0.0.1:4173/']);
	evidence.timings.coldOpenMs = Date.now() - openStarted;
	console.log(`cold open: ${evidence.timings.coldOpenMs} ms`);
	expect('part 1: open output has the title', opened.stdout.includes('Browser Live Title'), full('open', opened));
	const snapshot = await browser('snapshot', ['snapshot']);
	expect('part 1: snapshot has the heading', snapshot.stdout.includes('Browser Live Heading'), snapshot.stdout);
	expect('part 1: snapshot has the button', snapshot.stdout.includes('Press me'), snapshot.stdout);
	await browser('click', ['click', '#b']);
	const text = await browser('getText', ['get', 'text', '#out']);
	expect('part 1: #out is "clicked ok"', text.stdout.trim() === 'clicked ok', full('get text', text));
	await browser('screenshot', ['screenshot', '/tmp/shot.png']);
	evidence.timings.part1ScreenshotBytes = await expectPng('part 1', '/tmp/shot.png');

	// Part 2: a user-given command against the mounted project.
	if (appCommand) {
		const logFile = '/tmp/app-command.log';
		// base64 so that no quoting of the user's command line can break the launcher.
		const encoded = Buffer.from(appCommand, 'utf8').toString('base64');
		const launched = await vm(
			`cmd="$(printf %s '${encoded}' | base64 -d)"\n` +
				`nohup bash -lc "$cmd" > ${logFile} 2>&1 < /dev/null &\necho launched`
		);
		expect('part 2: command launched', launched.exitCode === 0, full('launch', launched));
		const readyStarted = Date.now();
		const ready2 = await waitForUrl(appUrl, readySeconds, logFile);
		evidence.timings.appReadyMs = Date.now() - readyStarted;
		expect(`part 2: ${appUrl} answers 200 within ${readySeconds} s`, ready2.ok, full('wait', ready2.result));
		console.log(`app ready after ${evidence.timings.appReadyMs} ms`);

		const appOpen = await browser('appOpen', ['open', appUrl]);
		const title = appOpen.stdout.replace(/^\s*✓?\s*/u, '').trim();
		expect('part 2: open output (title) is not empty', title !== '', full('open', appOpen));
		const appSnapshot = await browser('appSnapshot', ['snapshot']);
		if (appSelector) {
			expect(
				`part 2: snapshot contains "${appSelector}"`,
				appSnapshot.stdout.includes(appSelector),
				appSnapshot.stdout
			);
		}
		await browser('appScreenshot', ['screenshot', '/tmp/app.png']);
		evidence.timings.appScreenshotBytes = await expectPng('part 2', '/tmp/app.png');
		if (screenshotOut) {
			// The meta directory is a mount, so a file written there is readable from the host (like the probe file of ExecLiveCheck).
			const outputsInVm = translator.toSandbox(path.join(meta, 'outputs'), 'outputs');
			const copied = await vm(`cp /tmp/app.png '${outputsInVm}/app.png'`);
			expect('part 2: screenshot copied to the mounted outputs', copied.exitCode === 0, full('copy', copied));
			fs.mkdirSync(path.dirname(path.resolve(screenshotOut)), { recursive: true });
			fs.copyFileSync(path.join(meta, 'outputs', 'app.png'), path.resolve(screenshotOut));
			console.log(`screenshot written to ${path.resolve(screenshotOut)}`);
			evidence.notes.push(`screenshot copied to ${path.resolve(screenshotOut)}`);
		}
	}
} catch (error) {
	failed = true;
	evidence.error = error instanceof Error ? error.stack : String(error);
	console.error(`BROWSER CHECK FAILED: ${evidence.error}`);
} finally {
	try {
		await runtime.remove(sandbox);
		console.log(`cleanup: sandbox ${sandbox} removed`);
	} catch (error) {
		failed = true;
		console.error(
			`CLEANUP FAILED: run "sbx rm --force ${sandbox}" by hand: ${error instanceof Error ? error.message : String(error)}`
		);
	}
	fs.rmSync(root, { recursive: true, force: true });
	evidence.passed = !failed;
	fs.mkdirSync(path.dirname(outputFile), { recursive: true });
	fs.writeFileSync(outputFile, JSON.stringify(evidence, null, 2));
	console.log(`evidence: ${outputFile}`);
	process.exitCode = failed ? 1 : 0;
}
