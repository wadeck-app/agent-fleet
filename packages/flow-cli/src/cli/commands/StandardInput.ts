import * as fs from 'node:fs';

import { getBareErrorMessage } from 'shared-common/utils/getBareErrorMessage';

/**
 * The whole standard input as UTF-8 text. Reads until the writer closes it, so a command started without a pipe waits (a terminal) or
 * is refused by the platform: the callers say "--stdin needs a pipe" in their own message.
 * @throws Error naming the cause when stdin cannot be read.
 */
export function readStandardInput(): string {
	try {
		return fs.readFileSync(0, 'utf8');
	} catch (error) {
		throw new Error(`cannot read the standard input (${getBareErrorMessage(error)}). Fix: pipe the document in, e.g. "echo '{...}' | flow ... --stdin"`);
	}
}
