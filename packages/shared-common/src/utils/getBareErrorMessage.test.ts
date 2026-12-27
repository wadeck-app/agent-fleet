import { describe, expect, it } from 'vitest';

import { getBareErrorMessage } from './getBareErrorMessage';

class CustomError extends TypeError {}

describe('getBareErrorMessage', () => {
	it('returns the message of an Error without prefix', () => {
		expect(getBareErrorMessage(new Error('boom'))).toBe('boom');
	});

	it('returns the message of an Error subclass', () => {
		expect(getBareErrorMessage(new TypeError('bad type'))).toBe('bad type');
		expect(getBareErrorMessage(new CustomError('custom'))).toBe('custom');
	});

	it('returns a string as is', () => {
		expect(getBareErrorMessage('plain')).toBe('plain');
	});

	it('returns the string message of an object', () => {
		expect(getBareErrorMessage({ message: 'from object' })).toBe('from object');
	});

	it('falls back to String() for an object whose message is not a string', () => {
		expect(getBareErrorMessage({ message: 42 })).toBe('[object Object]');
	});

	it('falls back to String() for null, undefined and numbers', () => {
		expect(getBareErrorMessage(null)).toBe('null');
		expect(getBareErrorMessage(undefined)).toBe('undefined');
		expect(getBareErrorMessage(7)).toBe('7');
	});
});
