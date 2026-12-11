import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';

import { StepFacts } from './StepFacts.js';

afterEach(() => {
	cleanup();
});

describe('StepFacts', () => {
	it('lists each label with its value as a named description list', () => {
		render(
			<StepFacts
				facts={[
					{ label: 'Status', value: 'ok' },
					{ label: 'Kind', value: <b>agent</b> },
				]}
			/>
		);
		expect(screen.getByLabelText('Step facts').tagName).toBe('DL');
		expect(screen.getByText('Status')).toBeInTheDocument();
		expect(screen.getByText('ok')).toBeInTheDocument();
		expect(screen.getByText('agent')).toBeInTheDocument();
	});

	it('shows the tooltip of a row when it has one', async () => {
		render(<StepFacts facts={[{ label: 'Started', title: 'exact instant', value: 'yesterday' }]} />);
		await userEvent.hover(screen.getByText('yesterday'));
		expect(await screen.findByText('exact instant', {}, { timeout: 2000 })).toBeInTheDocument();
	});

	it('draws nothing without facts', () => {
		const { container } = render(<StepFacts facts={[]} />);
		expect(container).toBeEmptyDOMElement();
	});
});
