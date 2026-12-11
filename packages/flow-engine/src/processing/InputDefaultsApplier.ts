import { FlowAnalyzer } from '../analysis/FlowAnalyzer';
import type { FlowDefinition } from '../types';

/**
 * Applies the `default:` of the inputs a flow declares to the inputs a run was started with.
 *
 * Provided values always win (an empty string included). A default is stored as text, exactly as a
 * provided `-i key=value` is: it renders to the same text TemplateRenderer would give the raw value
 * (strings as is, objects and arrays as indented JSON, other values through String()).
 * Inputs of type `password` are skipped: their `default:` is a secret reference, resolved by the secrets layer.
 */
export class InputDefaultsApplier {
	/**
	 * @returns a new record: the provided inputs plus the defaults of the declared inputs that are absent
	 */
	public static apply<T>(
		flow: Pick<FlowDefinition, 'inputs'>,
		provided: Record<string, T>
	): Record<string, T | string> {
		const result: Record<string, T | string> = { ...provided };
		const declared = new FlowAnalyzer().normalizeInputs(flow.inputs ?? {});
		for (const [name, definition] of Object.entries(declared)) {
			if (definition.type === 'password' || definition.default === undefined || provided[name] !== undefined) {
				continue;
			}
			result[name] = InputDefaultsApplier.asText(definition.default);
		}
		return result;
	}

	private static asText(value: unknown): string {
		if (typeof value === 'string') {
			return value;
		}
		if (typeof value === 'object' && value !== null) {
			return JSON.stringify(value, null, 2);
		}
		return String(value);
	}
}
