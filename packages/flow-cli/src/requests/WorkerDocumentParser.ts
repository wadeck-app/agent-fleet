import type { WorkerFlow } from './WorkerDocuments.js';

/** What a replicated `register` carries on stdin (docs/flow-worker-directory.md): the machine and the date come from the command flags. */
export interface RegistrationBody {
	version: string;
	flows: WorkerFlow[];
}

/** Largest body of a register, in bytes (the typed allow entry declares the same limit). */
export const REGISTRATION_BODY_MAX_BYTES = 4096;
const NAME_MAX_CHARS = 128;
const VERSION_MAX_CHARS = 64;
// Any control character is refused: these names end up in logs and terminals.
// eslint-disable-next-line no-control-regex
const CONTROL_CHARACTER = /[\u0000-\u001f\u007f]/;

/** Reads the body of a replicated `register`. Every failure is an Error whose message is the reason to show (refused, the same verdict on every node). */
export class WorkerDocumentParser {
	/** @throws Error naming the first thing wrong with the body. */
	static registrationBody(raw: string): RegistrationBody {
		const bytes = Buffer.byteLength(raw, 'utf8');
		if (bytes > REGISTRATION_BODY_MAX_BYTES) {
			throw new Error(`the body is ${String(bytes)} bytes, over the ${String(REGISTRATION_BODY_MAX_BYTES)} a registration may carry`);
		}
		let value: unknown;
		try {
			value = JSON.parse(raw);
		} catch (error) {
			throw new Error(`the body is not valid JSON (${String(error)})`);
		}
		const document = WorkerDocumentParser.exactObject(value, 'the body', ['version', 'flows']);
		const version = WorkerDocumentParser.text(document.version, '"version"', VERSION_MAX_CHARS);
		if (!Array.isArray(document.flows)) {
			throw new Error('"flows" must be an array');
		}
		const seen = new Set<string>();
		const flows = document.flows.map((item: unknown, index): WorkerFlow => {
			const where = `"flows[${String(index)}]"`;
			const fields = WorkerDocumentParser.exactObject(item, where, ['flow', 'project']);
			const flow = WorkerDocumentParser.text(fields.flow, `${where}.flow`, NAME_MAX_CHARS);
			const project = WorkerDocumentParser.text(fields.project, `${where}.project`, NAME_MAX_CHARS);
			const key = JSON.stringify([project, flow]);
			if (seen.has(key)) {
				throw new Error(`${where} repeats the flow "${flow}" of the project "${project}"`);
			}
			seen.add(key);
			return { flow, project };
		});
		return { version, flows };
	}

	private static exactObject(value: unknown, where: string, keys: readonly string[]): Record<string, unknown> {
		if (value === null || typeof value !== 'object' || Array.isArray(value)) {
			throw new Error(`${where} must be a JSON object`);
		}
		const object = value as Record<string, unknown>;
		const extra = Object.keys(object).filter(key => !keys.includes(key));
		if (extra.length > 0) {
			throw new Error(`${where} has an unknown key "${extra[0] ?? ''}" (accepted: ${keys.join(', ')}); a newer flow-cli may have written it, which a new --schema would announce`);
		}
		return object;
	}

	private static text(value: unknown, where: string, maxChars: number): string {
		if (typeof value !== 'string' || value === '' || value.length > maxChars || CONTROL_CHARACTER.test(value)) {
			throw new Error(`${where} must be a non-empty string of at most ${String(maxChars)} characters without control characters`);
		}
		return value;
	}
}
