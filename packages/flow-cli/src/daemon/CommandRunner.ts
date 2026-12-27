import { execFile } from 'node:child_process';

import { getBareErrorMessage } from 'shared-common/utils/getBareErrorMessage';

/** Outcome of one external command; a non-zero exit is data, `code: null` means the command could not be run at all. */
export interface CommandResult {
	code: number | null;
	stdout: string;
	stderr: string;
}

/** Runs `command args` and never rejects: failures to run it are reported as `code: null`. */
export function runCommand(command: string, args: string[]): Promise<CommandResult> {
	return new Promise(resolve => {
		execFile(command, args, { encoding: 'utf8', windowsHide: true }, (error, stdout, stderr) => {
			if (error === null) {
				resolve({ code: 0, stdout, stderr });
			} else if (typeof error.code === 'number') {
				resolve({ code: error.code, stdout, stderr });
			} else {
				resolve({ code: null, stdout, stderr: `${command} ${args.join(' ')}: ${getBareErrorMessage(error)}` });
			}
		});
	});
}
