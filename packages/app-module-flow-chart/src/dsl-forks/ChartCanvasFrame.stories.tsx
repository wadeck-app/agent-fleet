import type { Meta, StoryObj } from '@storybook/react';

import { ChartCanvasFrame } from './ChartCanvasFrame.js';

const meta: Meta<typeof ChartCanvasFrame> = {
	title: 'Flow chart/ChartCanvasFrame',
	component: ChartCanvasFrame,
	parameters: { layout: 'padded' },
};
export default meta;
type Story = StoryObj<typeof ChartCanvasFrame>;

export const Empty: Story = {
	args: { height: 420, children: null },
};

export const WithContent: Story = {
	args: {
		height: 420,
		children: <div className="p-4 text-sm text-content">The nodes and edges of the chart are drawn here.</div>,
	},
};

// The frame never gets shorter than its 420px floor, whatever the height asked.
export const HeightBelowTheFloor: Story = {
	args: {
		height: 200,
		children: <div className="p-4 text-sm text-content">Asked 200px, kept at the 420px minimum.</div>,
	},
};

export const Tall: Story = {
	args: {
		height: 720,
		children: <div className="p-4 text-sm text-content">A chart of many steps asks for a taller frame.</div>,
	},
};
