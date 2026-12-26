import { resolveOwnBundlePath } from '@wadeck-app/shared-cli/resolveOwnBundlePath';
import type { Command } from 'commander';
import * as fs from 'node:fs';
import { fileURLToPath } from 'node:url';

import { FLOW_BUNDLE_NAME } from '../cli/FlowBundleName.js';
import { readStandardInput } from '../cli/commands/StandardInput.js';
import { workerApplyOn } from '../cli/commands/WorkerApplyCommand.js';
import { flowConfigDir } from '../config/FlowConfigDir.js';
import { DistributeAlias } from './DistributeAlias.js';
import { DistributeMain, type DistributeMainDeps } from './DistributeMain.js';

/** The real wiring of `flow distribute`. The bundle is resolved here, once per call: only the alias commands need it. */
export function realDistributeDeps(): DistributeMainDeps {
	const bundlePath = resolveOwnBundlePath(FLOW_BUNDLE_NAME, fileURLToPath(import.meta.url));
	return {
		env: process.env,
		readStdin: readStandardInput,
		apply: request => workerApplyOn(flowConfigDir())(request),
		nodePath: process.execPath,
		binPath: DistributeAlias.globalBinOf(bundlePath),
		exists: file => fs.existsSync(file),
		stdout: text => void process.stdout.write(text),
		stderr: text => void process.stderr.write(text),
	};
}

/**
 * `flow distribute ...` (docs/flow-distribute.md). Every word after `distribute` goes to {@link DistributeMain}: commander would end a
 * replicated command on an unknown flag with exit 1 (failed), where machine needs 10 (refused).
 */
export function registerDistributeCommand(program: Command, makeDeps: () => DistributeMainDeps = realDistributeDeps): void {
	program
		.command('distribute')
		.description("Plugin of 'machine distribute': alias and allow-set to sign, and the applier of the replicated worker registrations (docs/flow-distribute.md)")
		.helpOption(false)
		.allowUnknownOption()
		.allowExcessArguments()
		.argument('[words...]')
		.action(async (words: string[]) => {
			process.exitCode = await new DistributeMain(makeDeps()).run(words);
		});
}
