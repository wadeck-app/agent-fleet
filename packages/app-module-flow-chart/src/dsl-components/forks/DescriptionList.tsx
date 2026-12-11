import type { ReactNode } from 'react';

import { Tooltip } from '@wadeck-app/dsl-ui';

/**
 * @fork
 * @upstream DescriptionList
 * @lacks a two-column grid of muted term and value (dl/dt/dd) with a tooltip per row and a wrap mode; Text, Card and Section render no definition list
 * @considered Text, Card, Section, VerticalStack
 */
export interface Fact {
	label: string;
	/** Tooltip of the value. */
	title?: string | undefined;
	value: ReactNode;
}

/** `words` breaks at word boundaries first; `all` breaks anywhere (identifiers, hashes). */
export function DescriptionList({ facts, wrap }: { facts: readonly Fact[]; wrap: 'words' | 'all' }) {
	const valueClass = wrap === 'all' ? 'break-all' : 'break-words';
	return (
		<dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
			{facts.map(fact => (
				<div key={fact.label} className="contents">
					<dt className="text-muted">{fact.label}</dt>
					<dd className={valueClass}>
						{fact.title === undefined ? fact.value : <Tooltip content={fact.title}>{fact.value}</Tooltip>}
					</dd>
				</div>
			))}
		</dl>
	);
}
