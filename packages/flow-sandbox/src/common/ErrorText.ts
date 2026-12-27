import { getBareErrorMessage } from 'shared-common/utils/getBareErrorMessage';

/** The message of a caught value, for log lines and error texts. */
export function describeError(error: unknown): string {
	return getBareErrorMessage(error);
}
