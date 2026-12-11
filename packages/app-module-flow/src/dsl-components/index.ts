// violations-suppress: ts/no-barrel-index app-core-cli requires src/dsl-components/index.ts as the DSL library entry (default export of the component registry entries); it is not a re-export barrel
import { createElement } from 'react';

import type { ComponentRegistryEntry } from '@wadeck-app/dsl-renderer';
import { Banner } from '@wadeck-app/dsl-ui';

import { LogStream } from './LogStream.js';
import { LOG_STREAM_KEYS, readLogStreamProps } from './LogStreamProps.js';
import { RunBars } from './RunBars.js';
import { RUN_BARS_KEYS, readRunBarsProps } from './RunBarsProps.js';
import { RunList } from './RunList.js';
import { RUN_LIST_KEYS, readRunListProps } from './RunListProps.js';

// The platform checks only the root $type, never the props: a key outside the contract is refused here, before the component.
function refuseUnexpectedKeys(name: string, unexpectedKeys: string[], knownKeys: readonly string[]) {
	return createElement(Banner, {
		variant: 'danger',
		children: `flow:${name} does not accept ${unexpectedKeys.join(', ')}: its style is fixed. Keep only ${knownKeys.join(', ')}.`,
	});
}

// Registered by app-core as `flow:RunList`, `flow:RunBars` and `flow:LogStream`.
const entries: ComponentRegistryEntry[] = [
	{
		name: 'LogStream',
		category: 'composite',
		tags: ['flow', 'logs', 'list'],
		knownKeys: [...LOG_STREAM_KEYS],
		render: ({ node, ctx }) => {
			const { props, unexpectedKeys } = readLogStreamProps(node, ctx);
			return unexpectedKeys.length > 0
				? refuseUnexpectedKeys('LogStream', unexpectedKeys, LOG_STREAM_KEYS)
				: createElement(LogStream, props);
		},
	},
	{
		name: 'RunList',
		category: 'composite',
		tags: ['flow', 'runs', 'list'],
		knownKeys: [...RUN_LIST_KEYS],
		render: ({ node, ctx }) => {
			const { props, unexpectedKeys } = readRunListProps(node, ctx);
			return unexpectedKeys.length > 0
				? refuseUnexpectedKeys('RunList', unexpectedKeys, RUN_LIST_KEYS)
				: createElement(RunList, props);
		},
	},
	{
		name: 'RunBars',
		category: 'composite',
		tags: ['flow', 'runs', 'chart'],
		knownKeys: [...RUN_BARS_KEYS],
		render: ({ node, ctx }) => {
			const { props, unexpectedKeys } = readRunBarsProps(node, ctx);
			return unexpectedKeys.length > 0
				? refuseUnexpectedKeys('RunBars', unexpectedKeys, RUN_BARS_KEYS)
				: createElement(RunBars, props);
		},
	},
];

export default entries;
