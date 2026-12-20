import type { Meta, StoryObj } from '@storybook/react';

import { StepPanelFrame } from './StepPanelFrame.js';

const meta: Meta<typeof StepPanelFrame> = {
	title: 'Flow chart/StepPanelFrame',
	component: StepPanelFrame,
	parameters: { layout: 'padded' },
	args: {
		panelRef: undefined,
		layout: 'drawer',
		density: 'comfortable',
		onKeyDown: () => {},
		header: <div className="font-semibold">build</div>,
		children: <div className="overflow-auto p-4">Output of the step.</div>,
	},
	decorators: [
		Story => (
			<div className="h-96 w-80">
				<Story />
			</div>
		),
	],
};
export default meta;
type Story = StoryObj<typeof StepPanelFrame>;

export const DrawerComfortable: Story = {};

export const DrawerCompact: Story = { args: { density: 'compact' } };

export const Overlay: Story = { args: { layout: 'overlay' } };

// A body taller than the frame scrolls inside it, the header stays.
export const LongBody: Story = {
	args: {
		children: (
			<div className="overflow-auto p-4">
				{Array.from({ length: 40 }, (_, index) => (
					<p key={index}>Line {index + 1} of the step output.</p>
				))}
			</div>
		),
	},
};
