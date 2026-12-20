import type { Meta, StoryObj } from '@storybook/react';

import { StepPanelDockLayout } from './StepPanelDockLayout.js';

const canvas = (
	<div className="flex h-96 items-center justify-center rounded-lg border border-border bg-bg text-sm text-content">
		Canvas
	</div>
);
const panel = (
	<div className="h-full rounded-lg border border-border bg-surface p-4 text-sm text-content lg:pointer-events-auto">
		Step panel
	</div>
);

const meta: Meta<typeof StepPanelDockLayout> = {
	title: 'Flow chart/StepPanelDockLayout',
	component: StepPanelDockLayout,
	parameters: { layout: 'padded' },
	args: { canvas, panel, drawer: undefined },
};
export default meta;
type Story = StoryObj<typeof StepPanelDockLayout>;

export const FloatingWithPanel: Story = {};

export const FloatingWithoutPanel: Story = { args: { panel: undefined } };

export const DockedWithPanel: Story = {
	args: { drawer: { width: 320, min: 240, max: 560, defaultWidth: 320, onResize: () => {} } },
};

export const DockedWide: Story = {
	args: { drawer: { width: 560, min: 240, max: 560, defaultWidth: 320, onResize: () => {} } },
};

export const DockedWithoutPanel: Story = {
	args: { panel: undefined, drawer: { width: 320, min: 240, max: 560, defaultWidth: 320, onResize: () => {} } },
};
