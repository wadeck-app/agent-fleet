import { describe, expect, it } from 'vitest';

import type { FlowDefinition } from '../types';
import { InputDefaultsApplier } from './InputDefaultsApplier';

function flowWith(inputs: FlowDefinition['inputs']): Pick<FlowDefinition, 'inputs'> {
	return { inputs };
}

describe('InputDefaultsApplier', () => {
	it('applies the default of an input that is not provided', () => {
		const flow = flowWith({ tag: { type: 'text', required: false, default: 'flow-sandbox:m9' } });

		expect(InputDefaultsApplier.apply(flow, {})).toEqual({ tag: 'flow-sandbox:m9' });
	});

	it('keeps a provided value over the default', () => {
		const flow = flowWith({ tag: { type: 'text', default: 'from-default' } });

		expect(InputDefaultsApplier.apply(flow, { tag: 'from-cli' })).toEqual({ tag: 'from-cli' });
	});

	it('keeps an explicitly provided empty string over the default', () => {
		const flow = flowWith({ tag: { type: 'text', default: 'from-default' } });

		expect(InputDefaultsApplier.apply(flow, { tag: '' })).toEqual({ tag: '' });
	});

	it('leaves the shorthand form untouched', () => {
		const flow = flowWith({ tag: 'text' });

		expect(InputDefaultsApplier.apply(flow, {})).toEqual({});
	});

	it('does not invent a value for a required input without default', () => {
		const flow = flowWith({ tag: { type: 'text', required: true } });

		expect(InputDefaultsApplier.apply(flow, {})).toEqual({});
	});

	it('applies falsy defaults 0, false and the empty string, as text', () => {
		const flow = flowWith({
			count: { type: 'number', default: 0 },
			flag: { type: 'boolean', default: false },
			label: { type: 'text', default: '' },
		});

		expect(InputDefaultsApplier.apply(flow, {})).toEqual({ count: '0', flag: 'false', label: '' });
	});

	it('renders non-string defaults to the text the template renderer gives the raw value', () => {
		const flow = flowWith({
			list: { type: 'array', default: ['a', 'b'] },
			nothing: { type: 'text', default: null },
		});

		expect(InputDefaultsApplier.apply(flow, {})).toEqual({
			list: JSON.stringify(['a', 'b'], null, 2),
			nothing: 'null',
		});
	});

	it('skips password inputs: their default is a secret reference handled elsewhere', () => {
		const flow = flowWith({ token: { type: 'password', default: 'env://TOKEN' } });

		expect(InputDefaultsApplier.apply(flow, {})).toEqual({});
	});

	it('does not mutate the provided inputs and keeps the other provided keys', () => {
		const flow = flowWith({ tag: { type: 'text', default: 'd' } });
		const provided = { other: 'x' };

		const result = InputDefaultsApplier.apply(flow, provided);

		expect(result).toEqual({ other: 'x', tag: 'd' });
		expect(provided).toEqual({ other: 'x' });
	});

	it('accepts a flow without inputs', () => {
		expect(
			InputDefaultsApplier.apply({ inputs: undefined as unknown as FlowDefinition['inputs'] }, { a: '1' })
		).toEqual({ a: '1' });
	});
});
