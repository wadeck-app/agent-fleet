import { load } from 'js-yaml';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const view = load(
	readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../dsl-views/execution-logs-page.yaml'), 'utf8')
) as { sections: Record<string, unknown>[] };
// The page content sits in the stack shown for a found execution (the other section is the not-found notice).
const content = view.sections.find(section => section['$if'] === '$sources.logs.found')!['items'] as Record<
	string,
	unknown
>[];
// The table is the `table` option of the flow-logs-design experiment (the stream is the other one).
const design = content.find(section => section['id'] === 'flow-logs-design')!;
const table = (design['variants'] as Record<string, { view: Record<string, unknown> }>)['table']!.view;

describe('execution logs page: messages rendered as markdown', () => {
	it('opens a row panel with the markdown the route serves, only for rows the route marks expandable', () => {
		expect(table['expansionCondition']).toBe('expandable');
		expect(table['expansion']).toEqual({
			$type: 'Markdown',
			text: '$ctx.row.markdown',
			maxHeight: '30rem',
			maxChars: 20000,
		});
	});

	// Without it the table remembers the open row by its place: a filter then opens another line (an empty panel).
	it('remembers the open row by the id of the line the route serves', () => {
		expect(table['rowKey']).toBe('id');
	});

	it('keeps the cell a one-line plain preview, never the whole message', () => {
		const columns = table['columns'] as { key: string }[];
		expect(columns.map(column => column.key)).toContain('preview');
		expect(columns.map(column => column.key)).not.toContain('message');
	});

	// The keys are checked against dsl-ui's own list by views.test.ts (the unknown-key walker of the dev shell).
	it('uses the dsl-ui Markdown node, not a module component', () => {
		const expansion = table['expansion'] as Record<string, unknown>;
		expect(expansion['$type']).toBe('Markdown');
	});
});
