import { fireEvent, render, screen } from '@testing-library/react';
import { ColumnHelpers, DataTable } from '@wadeck-app/dsl-ui';
import { describe, expect, it } from 'vitest';

type Row = {
	id: string;
	preview: string;
	expandable: boolean;
	markdown: string;
};

// The rows GET /executions/:id/logs serves (id: LogEntryId.ts, the same line keeps its id whatever the filter).
const MESSAGES = ['start', 'GET /health', 'line one\nline two', 'GET /api/a', 'GET /api/b', 'GET /api/c'];
const served = (messages: string[]): Row[] =>
	messages.map(message => ({
		id: `id-${MESSAGES.indexOf(message)}`,
		preview: message.replace('\n', ' '),
		expandable: message.includes('\n'),
		markdown: message.includes('\n') ? message : '',
	}));

const columns = [ColumnHelpers.text<Row>('preview', 'Message')];
const renderNode = (_node: Record<string, unknown>, ctx: Record<string, unknown>) => (
	<span data-testid="panel">{(ctx['row'] as Row).markdown}</span>
);

function table(rows: Row[]) {
	return (
		<DataTable
			rows={rows}
			columns={columns}
			rowKey="id"
			expansion={{ $type: 'Markdown' }}
			expansionCondition="expandable"
			renderNode={renderNode}
		/>
	);
}

describe('execution logs table: an opened line and the Message filter', () => {
	it('shows no panel row once the filter removes the opened line, and no empty one for a line that cannot open', () => {
		const { rerender } = render(table(served(MESSAGES)));
		// Only the multi-line message has a toggle.
		fireEvent.click(screen.getByRole('button', { name: 'Expand row' }));
		expect(screen.getAllByTestId('panel')).toHaveLength(1);

		// "GET /api" keeps lines 4 to 6: the opened line (3rd) is gone, nothing may stay open in its place.
		rerender(table(served(MESSAGES.filter(message => message.startsWith('GET /api')))));

		expect(screen.queryAllByTestId('panel')).toHaveLength(0);
		expect(screen.getAllByRole('row')).toHaveLength(1 + 3);
	});

	it('keeps the same line open when the filter keeps it', () => {
		const { rerender } = render(table(served(MESSAGES)));
		fireEvent.click(screen.getByRole('button', { name: 'Expand row' }));

		rerender(table(served(MESSAGES.filter(message => message.includes('line')))));

		expect(screen.getByTestId('panel')).toHaveTextContent('line one');
	});
});
