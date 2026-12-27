#!/usr/bin/env node

/**
 * Replays the REAL captured outputs of ONE sbx version (fixtures/sbx-<SBX_REPLAY_VERSION>/) for the few commands whose
 * failure texts SbxCliRuntime interprets: `version`, `ls --json`, and the errors of a missing sandbox (`exec`, `stop`, `rm`,
 * `cp`; the sandbox name is `fs-capture-missing`, the one the fixtures were captured with) and the start notice of
 * `exec` on a stopped sandbox (any other name). Anything else is refused loudly. Used by SbxFixtureContract.test.ts to run
 * the runtime against every validated version, which the 0.51.0-only sbx-mock cannot do.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

function fail(message) {
	process.stderr.write(`sbx-replay: ${message}\n`);
	process.exit(2);
}

const version = process.env.SBX_REPLAY_VERSION;
if (!version) fail('SBX_REPLAY_VERSION is not set.');
const directory = path.join(path.dirname(fileURLToPath(import.meta.url)), '../..', '..', 'fixtures', `sbx-${version}`);
const manifest = JSON.parse(fs.readFileSync(path.join(directory, 'manifest.json'), 'utf8'));

function replay(id, sandbox) {
	const command = manifest.commands.find(candidate => candidate.id === id);
	if (command === undefined) fail(`fixture ${id} is not in ${directory}`);
	const read = file => fs.readFileSync(path.join(directory, file), 'utf8');
	const withName = text => (sandbox === undefined ? text : text.replaceAll('<sandbox>', sandbox));
	process.stdout.write(withName(read(command.stdoutFile)));
	process.stderr.write(withName(read(command.stderrFile)));
	process.exit(command.exitCode);
}

const args = process.argv.slice(2);
const missing = 'fs-capture-missing';
if (args[0] === 'version') replay('version');
else if (args[0] === 'ls' && args[1] === '--json') replay('ls-json');
else if (args[0] === 'exec') replay(args[1] === missing ? 'err-exec-missing' : 'exec-after-stop', args[1]);
else if (args[0] === 'stop') replay('err-stop-missing');
else if (args[0] === 'rm') replay('err-rm-missing');
else if (args[0] === 'cp') replay('err-cp-missing');
else fail(`no fixture for: sbx ${args.join(' ')}`);
