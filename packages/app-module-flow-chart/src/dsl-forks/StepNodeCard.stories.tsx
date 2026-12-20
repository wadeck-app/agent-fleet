import type { Meta, StoryObj } from '@storybook/react';
import { ReactFlowProvider } from '@xyflow/react';

import { StepNodeCard } from './StepNodeCard.js';

const meta: Meta<typeof StepNodeCard> = {
	title: 'Flow chart/StepNodeCard',
	component: StepNodeCard,
	parameters: { layout: 'centered' },
	args: {
		stepId: 'build',
		label: 'build',
		kind: 'script',
		status: 'completed',
		outcome: undefined,
		ariaLabel: 'build, completed',
		look: 'completed',
		glyph: '\u2713',
		statusLabel: 'Completed',
		ordinal: 1,
		details: '2.1s',
		selected: false,
		horizontal: true,
		toggle: null,
	},
	// The handles read the React Flow store, which a node gets from the chart.
	decorators: [
		Story => (
			<ReactFlowProvider>
				<div className="h-24 w-56">
					<Story />
				</div>
			</ReactFlowProvider>
		),
	],
};
export default meta;
type Story = StoryObj<typeof StepNodeCard>;

export const Completed: Story = {};

export const Failed: Story = {
	args: {
		status: 'failed',
		look: 'failed',
		glyph: '\u2717',
		statusLabel: 'Failed',
		ariaLabel: 'build, failed',
		details: 'exit 1',
	},
};

export const Running: Story = {
	args: {
		status: 'running',
		look: 'running',
		glyph: '\u25CF',
		statusLabel: 'Running',
		ariaLabel: 'build, running',
		details: '12s',
	},
};

export const Pending: Story = {
	args: {
		status: 'pending',
		look: 'pending',
		glyph: '\u25CB',
		statusLabel: 'Pending',
		ariaLabel: 'build, pending',
		ordinal: undefined,
		details: '',
	},
};

export const NotReached: Story = {
	args: {
		status: undefined,
		look: 'not-reached',
		glyph: '\u2013',
		statusLabel: 'Not reached',
		ariaLabel: 'build, not reached',
		ordinal: undefined,
		details: '',
	},
};

export const Selected: Story = { args: { selected: true } };

export const Vertical: Story = { args: { horizontal: false } };

export const RemovedFromTheFile: Story = {
	args: {
		kind: 'removed',
		look: 'none',
		status: undefined,
		glyph: '\u2013',
		statusLabel: 'No run',
		ariaLabel: 'build, removed',
		ordinal: undefined,
		details: '',
	},
};

export const LongLabel: Story = {
	args: { label: 'a step whose name is much too long to fit on a single line of the card', kind: 'sub_flow' },
};
