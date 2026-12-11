import type { ReactElement, ReactNode } from 'react';
import { isValidElement } from 'react';

import { type KeyValueItem, KeyValueList, Tooltip } from '@wadeck-app/dsl-ui';

export interface Fact {
	label: string;
	/** Tooltip of the value. */
	title?: string | undefined;
	value: ReactNode;
}

function toItem(fact: Fact): KeyValueItem {
	const { label, title, value } = fact;
	if (title !== undefined) {
		return { label, node: <Tooltip content={title}>{value as ReactElement}</Tooltip> };
	}
	// KeyValueList takes text and numbers as `value`; only an element is accepted as `node`.
	if (typeof value === 'string' || typeof value === 'number') {
		return { label, value };
	}
	if (isValidElement(value)) {
		return { label, node: value };
	}
	throw new Error(`Fact '${label}' needs a string, a number or a React element as value.`);
}

/** The facts of a step as label and value rows; a value that is an element (a DateText) is kept as it is, with an optional tooltip. */
export function StepFacts({ facts }: { facts: readonly Fact[] }) {
	// KeyValueList reports an empty list as an authoring error: a step without facts shows nothing instead.
	if (facts.length === 0) {
		return null;
	}
	return <KeyValueList ariaLabel="Step facts" items={facts.map(toItem)} />;
}
