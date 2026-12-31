import { getBareErrorMessage } from 'shared-common/utils/getBareErrorMessage';

/** What a `flow remote` call ended with, read from the one JSON document of `machine run --json`. */
import { isRecord } from 'shared-common/utils/isRecord';

export type RemoteOutcome =
	| { kind: 'success'; stdout: string; stderr: string }
	| { kind: 'remote-failure'; exitCode: number; stdout: string; stderr: string }
	| { kind: 'truncated'; stdout: string; stderr: string }
	| { kind: 'timed-out'; code: string; message: string; stdout: string; stderr: string }
	| { kind: 'refused'; code: string; message: string; reason: string | undefined }
	| { kind: 'error'; code: string; message: string }
	| { kind: 'unreadable'; problem: string; raw: string };

// Codes of `machine run --json` (run-log.md, "machine run --json shape"), by the `type` they may come with.
const RESULT_CODES: readonly string[] = ['ok', 'timeout'];
const REFUSED_CODES: readonly string[] = [
	'refused:not-allowed',
	'refused:input-not-allowed',
	'refused:input-too-large',
	'refused:input-chars',
	'refused:input-format',
	'refused:input-declaration-missing',
	'refused:cannot-be-allowed',
	'refused:deny-listed',
	'refused:other',
	'denied',
	'target-too-old',
];
const ERROR_CODES: readonly string[] = ['timeout', 'unreachable', 'unknown-machine', 'usage', 'failed'];

/**
 * Turns the stdout of `machine run --json` into an outcome. Anything that does not match the documented shape (not JSON, a
 * missing field, a code or type this reader does not know) is `unreadable` and carries the raw text: there is no guessing.
 */
export class RemoteResultReader {
	static read(raw: string): RemoteOutcome {
		let document: unknown;
		try {
			document = JSON.parse(raw);
		} catch (err) {
			return {
				kind: 'unreadable',
				problem: `stdout of machine is not a JSON document (${getBareErrorMessage(err)})`,
				raw,
			};
		}
		if (!isRecord(document)) {
			return { kind: 'unreadable', problem: 'the JSON document is not an object', raw };
		}
		const fields = document;
		const type = fields['type'];
		const code = fields['code'];
		const message = fields['message'];
		if (typeof type !== 'string' || typeof code !== 'string' || typeof message !== 'string') {
			return { kind: 'unreadable', problem: 'the document lacks a string "type", "code" or "message"', raw };
		}
		switch (type) {
			case 'result':
				return RemoteResultReader.readResult(fields, code, message, raw);
			case 'refused':
				return RemoteResultReader.readRefused(fields, code, message, raw);
			case 'error':
				return ERROR_CODES.includes(code)
					? { kind: 'error', code, message }
					: { kind: 'unreadable', problem: `unknown code "${code}" for type "error"`, raw };
		}
		return { kind: 'unreadable', problem: `unknown type "${type}"`, raw };
	}

	private static readResult(
		fields: Record<string, unknown>,
		code: string,
		message: string,
		raw: string
	): RemoteOutcome {
		if (!RESULT_CODES.includes(code)) {
			return { kind: 'unreadable', problem: `unknown code "${code}" for type "result"`, raw };
		}
		const { stdout, stderr, exitCode, truncated, timedOut } = fields;
		if (
			typeof stdout !== 'string' ||
			typeof stderr !== 'string' ||
			typeof truncated !== 'boolean' ||
			typeof timedOut !== 'boolean' ||
			(exitCode !== null && typeof exitCode !== 'number')
		) {
			return {
				kind: 'unreadable',
				problem: 'a "result" lacks stdout, stderr, exitCode, truncated or timedOut of the documented type',
				raw,
			};
		}
		if (truncated) {
			return { kind: 'truncated', stdout, stderr };
		}
		if (timedOut || code === 'timeout') {
			return { kind: 'timed-out', code, message, stdout, stderr };
		}
		if (exitCode === null) {
			return {
				kind: 'unreadable',
				problem: 'the command has no exit code although it was neither cut nor timed out',
				raw,
			};
		}
		return exitCode === 0
			? { kind: 'success', stdout, stderr }
			: { kind: 'remote-failure', exitCode, stdout, stderr };
	}

	private static readRefused(
		fields: Record<string, unknown>,
		code: string,
		message: string,
		raw: string
	): RemoteOutcome {
		if (!REFUSED_CODES.includes(code)) {
			return { kind: 'unreadable', problem: `unknown code "${code}" for type "refused"`, raw };
		}
		const reason = fields['reason'];
		if (reason !== undefined && typeof reason !== 'string') {
			return { kind: 'unreadable', problem: '"reason" of a refusal is not a string', raw };
		}
		return { kind: 'refused', code, message, reason };
	}
}
