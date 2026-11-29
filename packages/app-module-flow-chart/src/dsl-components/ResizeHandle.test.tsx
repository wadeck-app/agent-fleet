import { useState } from 'react';

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { resetReportedMessages } from './ReportOnce.js';
import { ResizeHandle } from './ResizeHandle.js';
import type { ResizeHandleProps } from './ResizeHandle.js';

type Props = Partial<ResizeHandleProps>;

// Controlled host: what a real caller does with onChange.
function Host({ onChange, ...props }: Props & { onChange?: (value: number) => void }) {
	const [value, setValue] = useState(props.value ?? 300);
	return (
		<ResizeHandle
			label="Resize the panel"
			min={100}
			max={500}
			edge="left"
			{...props}
			value={value}
			onChange={next => {
				onChange?.(next);
				setValue(next);
			}}
		/>
	);
}

function setup(props: Props = {}) {
	const onChange = vi.fn();
	render(<Host {...props} onChange={onChange} />);
	return { handle: screen.getByRole('separator', { name: 'Resize the panel' }), onChange };
}

let warn: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
	resetReportedMessages();
	warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
});

describe('ResizeHandle semantics', () => {
	it('is a focusable vertical separator named by its label, announcing value, limits and text', () => {
		const { handle } = setup();
		expect(handle).toHaveAttribute('aria-orientation', 'vertical');
		expect(handle).toHaveAttribute('aria-valuenow', '300');
		expect(handle).toHaveAttribute('aria-valuemin', '100');
		expect(handle).toHaveAttribute('aria-valuemax', '500');
		expect(handle).toHaveAttribute('aria-valuetext', '300px');
		expect(handle).toHaveAttribute('tabindex', '0');
		expect(handle).not.toHaveAttribute('aria-disabled');
		expect(warn).not.toHaveBeenCalled();
	});

	it('announces the unit it was given', () => {
		const { handle } = setup({ unit: 'rem' });
		expect(handle).toHaveAttribute('aria-valuetext', '300rem');
	});

	it('takes the caller placement classes and the side from edge', () => {
		const left = setup({ className: 'hidden lg:block' });
		expect(left.handle).toHaveClass('hidden', 'lg:block', 'left-0');
		expect(left.handle).not.toHaveClass('right-0');
		cleanup();
		const right = setup({ edge: 'right' });
		expect(right.handle).toHaveClass('right-0');
		expect(right.handle).not.toHaveClass('left-0');
	});
});

describe('ResizeHandle keyboard', () => {
	it('on a left edge, ArrowLeft widens and ArrowRight narrows by one step', () => {
		const { handle, onChange } = setup();
		fireEvent.keyDown(handle, { key: 'ArrowLeft' });
		expect(handle).toHaveAttribute('aria-valuenow', '316');
		fireEvent.keyDown(handle, { key: 'ArrowRight' });
		fireEvent.keyDown(handle, { key: 'ArrowRight' });
		expect(handle).toHaveAttribute('aria-valuenow', '284');
		expect(onChange.mock.calls).toEqual([[316], [300], [284]]);
	});

	it('on a right edge, ArrowRight widens and ArrowLeft narrows', () => {
		const { handle } = setup({ edge: 'right' });
		fireEvent.keyDown(handle, { key: 'ArrowRight' });
		expect(handle).toHaveAttribute('aria-valuenow', '316');
		fireEvent.keyDown(handle, { key: 'ArrowLeft' });
		fireEvent.keyDown(handle, { key: 'ArrowLeft' });
		expect(handle).toHaveAttribute('aria-valuenow', '284');
	});

	it('uses the step prop, and four times as much with Shift', () => {
		const { handle } = setup({ step: 10 });
		fireEvent.keyDown(handle, { key: 'ArrowLeft' });
		expect(handle).toHaveAttribute('aria-valuenow', '310');
		fireEvent.keyDown(handle, { key: 'ArrowLeft', shiftKey: true });
		expect(handle).toHaveAttribute('aria-valuenow', '350');
	});

	it('goes to the limits with Home and End, and stops at them', () => {
		const { handle, onChange } = setup();
		fireEvent.keyDown(handle, { key: 'Home' });
		expect(handle).toHaveAttribute('aria-valuenow', '100');
		fireEvent.keyDown(handle, { key: 'ArrowRight' });
		expect(handle).toHaveAttribute('aria-valuenow', '100');
		fireEvent.keyDown(handle, { key: 'End' });
		expect(handle).toHaveAttribute('aria-valuenow', '500');
		fireEvent.keyDown(handle, { key: 'ArrowLeft', shiftKey: true });
		expect(handle).toHaveAttribute('aria-valuenow', '500');
		// Home, End; the two presses that changed nothing did not call onChange.
		expect(onChange.mock.calls).toEqual([[100], [500]]);
	});

	it('clamps a step that overshoots a limit', () => {
		const { handle } = setup({ value: 495 });
		fireEvent.keyDown(handle, { key: 'ArrowLeft' });
		expect(handle).toHaveAttribute('aria-valuenow', '500');
	});

	it('ignores other keys and modified arrows, and leaves them to the browser', () => {
		const { handle, onChange } = setup();
		for (const init of [
			{ key: 'a' },
			{ key: 'Enter' },
			{ key: 'ArrowUp' },
			{ key: 'ArrowLeft', ctrlKey: true },
			{ key: 'ArrowLeft', altKey: true },
			{ key: 'ArrowLeft', metaKey: true },
		]) {
			expect(fireEvent.keyDown(handle, init)).toBe(true);
		}
		expect(onChange).not.toHaveBeenCalled();
	});

	it('prevents the default of a key it handled (the page must not scroll)', () => {
		const { handle } = setup();
		expect(fireEvent.keyDown(handle, { key: 'ArrowLeft' })).toBe(false);
	});
});

describe('ResizeHandle pointer', () => {
	it('captures the pointer on press and releases it on release', () => {
		const set = vi.spyOn(Element.prototype, 'setPointerCapture');
		const release = vi.spyOn(Element.prototype, 'releasePointerCapture');
		const { handle } = setup();
		fireEvent.pointerDown(handle, { clientX: 500, pointerId: 7 });
		expect(set).toHaveBeenCalledWith(7);
		expect(handle.hasPointerCapture(7)).toBe(true);
		fireEvent.pointerUp(handle, { clientX: 500, pointerId: 7 });
		expect(release).toHaveBeenCalledWith(7);
		expect(handle.hasPointerCapture(7)).toBe(false);
	});

	it('on a left edge, dragging to the left widens and to the right narrows', () => {
		const { handle, onChange } = setup();
		fireEvent.pointerDown(handle, { clientX: 500, pointerId: 1 });
		fireEvent.pointerMove(handle, { clientX: 460, pointerId: 1 });
		expect(handle).toHaveAttribute('aria-valuenow', '340');
		fireEvent.pointerMove(handle, { clientX: 530, pointerId: 1 });
		expect(handle).toHaveAttribute('aria-valuenow', '270');
		expect(onChange.mock.calls).toEqual([[340], [270]]);
	});

	it('on a right edge, dragging to the right widens', () => {
		const { handle } = setup({ edge: 'right' });
		fireEvent.pointerDown(handle, { clientX: 500, pointerId: 1 });
		fireEvent.pointerMove(handle, { clientX: 540, pointerId: 1 });
		expect(handle).toHaveAttribute('aria-valuenow', '340');
	});

	it('clamps a drag to the limits, and measures from where the press started', () => {
		const { handle } = setup();
		fireEvent.pointerDown(handle, { clientX: 500, pointerId: 1 });
		fireEvent.pointerMove(handle, { clientX: 0, pointerId: 1 });
		expect(handle).toHaveAttribute('aria-valuenow', '500');
		// Back past the start point: the width follows the pointer, not the clamped width.
		fireEvent.pointerMove(handle, { clientX: 480, pointerId: 1 });
		expect(handle).toHaveAttribute('aria-valuenow', '320');
		fireEvent.pointerMove(handle, { clientX: 5000, pointerId: 1 });
		expect(handle).toHaveAttribute('aria-valuenow', '100');
	});

	it('calls onChange only when the width changed', () => {
		const { handle, onChange } = setup();
		fireEvent.pointerDown(handle, { clientX: 500, pointerId: 1 });
		fireEvent.pointerMove(handle, { clientX: 500, pointerId: 1 });
		fireEvent.pointerMove(handle, { clientX: 490, pointerId: 1 });
		fireEvent.pointerMove(handle, { clientX: 490, pointerId: 1 });
		expect(onChange.mock.calls).toEqual([[310]]);
	});

	it('stops following the pointer after release, cancel and lost capture', () => {
		for (const end of [fireEvent.pointerUp, fireEvent.pointerCancel, fireEvent.lostPointerCapture]) {
			const { handle, onChange } = setup();
			fireEvent.pointerDown(handle, { clientX: 500, pointerId: 1 });
			fireEvent.pointerMove(handle, { clientX: 490, pointerId: 1 });
			end(handle, { pointerId: 1 });
			fireEvent.pointerMove(handle, { clientX: 400, pointerId: 1 });
			expect(onChange.mock.calls).toEqual([[310]]);
			cleanup();
		}
	});

	it('ignores moves without a press, other pointers and other buttons', () => {
		const { handle, onChange } = setup();
		fireEvent.pointerMove(handle, { clientX: 400, pointerId: 1 });
		fireEvent.pointerDown(handle, { clientX: 500, pointerId: 1, button: 2 });
		fireEvent.pointerMove(handle, { clientX: 400, pointerId: 1 });
		fireEvent.pointerDown(handle, { clientX: 500, pointerId: 1, button: 0 });
		fireEvent.pointerMove(handle, { clientX: 400, pointerId: 2 });
		fireEvent.pointerUp(handle, { clientX: 400, pointerId: 2 });
		fireEvent.pointerMove(handle, { clientX: 490, pointerId: 1 });
		expect(onChange.mock.calls).toEqual([[310]]);
	});

	it('prevents the default of the press so the drag does not select text', () => {
		const { handle } = setup();
		expect(fireEvent.pointerDown(handle, { clientX: 500, pointerId: 1 })).toBe(false);
	});
});

describe('ResizeHandle double-click', () => {
	it('restores defaultValue, once', () => {
		const { handle, onChange } = setup({ defaultValue: 250 });
		fireEvent.keyDown(handle, { key: 'End' });
		fireEvent.doubleClick(handle);
		expect(handle).toHaveAttribute('aria-valuenow', '250');
		fireEvent.doubleClick(handle);
		expect(onChange.mock.calls).toEqual([[500], [250]]);
	});

	it('clamps a defaultValue outside the limits', () => {
		const { handle } = setup({ defaultValue: 900 });
		fireEvent.doubleClick(handle);
		expect(handle).toHaveAttribute('aria-valuenow', '500');
	});

	it('does nothing without a defaultValue, or with one that is not a number', () => {
		const { handle, onChange } = setup();
		fireEvent.doubleClick(handle);
		cleanup();
		const other = setup({ defaultValue: Number.NaN });
		fireEvent.doubleClick(other.handle);
		expect(onChange).not.toHaveBeenCalled();
		expect(other.onChange).not.toHaveBeenCalled();
	});
});

describe('ResizeHandle odd input', () => {
	it('is disabled and warns once when min is not below max, and never calls onChange', () => {
		const { handle, onChange } = setup({ min: 300, max: 300 });
		expect(handle).toHaveAttribute('aria-disabled', 'true');
		expect(handle).toHaveAttribute('tabindex', '-1');
		expect(handle).not.toHaveAttribute('aria-valuenow');
		expect(handle).not.toHaveAttribute('aria-valuemin');
		expect(handle).not.toHaveAttribute('aria-valuetext');
		fireEvent.keyDown(handle, { key: 'ArrowLeft' });
		fireEvent.keyDown(handle, { key: 'End' });
		fireEvent.pointerDown(handle, { clientX: 500, pointerId: 1 });
		fireEvent.pointerMove(handle, { clientX: 400, pointerId: 1 });
		fireEvent.doubleClick(handle);
		expect(onChange).not.toHaveBeenCalled();
		expect(warn).toHaveBeenCalledTimes(1);
		expect(warn.mock.calls[0]?.[0]).toMatch(/"Resize the panel".*min \(300\) must be lower than max \(300\)/);
	});

	it('is disabled and warns once for a value that is not a finite number', () => {
		const { handle, onChange } = setup({ value: Number.NaN });
		expect(handle).toHaveAttribute('aria-disabled', 'true');
		fireEvent.keyDown(handle, { key: 'Home' });
		expect(onChange).not.toHaveBeenCalled();
		expect(warn).toHaveBeenCalledTimes(1);
		expect(warn.mock.calls[0]?.[0]).toMatch(/finite numbers/);
	});

	it('shows a value above or below the limits clamped, warns once, and does not call onChange by itself', () => {
		const { handle, onChange } = setup({ value: 900 });
		expect(handle).toHaveAttribute('aria-valuenow', '500');
		expect(handle).toHaveAttribute('aria-valuetext', '500px');
		expect(onChange).not.toHaveBeenCalled();
		expect(warn).toHaveBeenCalledTimes(1);
		expect(warn.mock.calls[0]?.[0]).toMatch(/value 900 is outside 100\.\.500; it is shown as 500/);
		cleanup();
		const below = setup({ value: -5 });
		expect(below.handle).toHaveAttribute('aria-valuenow', '100');
	});

	it('does not repeat the same warning on a re-render', () => {
		const view = render(
			<ResizeHandle
				label="Resize the panel"
				value={900}
				min={100}
				max={500}
				edge="left"
				onChange={() => undefined}
			/>
		);
		view.rerender(
			<ResizeHandle
				label="Resize the panel"
				value={900}
				min={100}
				max={500}
				edge="left"
				onChange={() => undefined}
			/>
		);
		expect(warn).toHaveBeenCalledTimes(1);
	});

	it.each([0, -3, Number.NaN])('warns once and uses the default step for step %s', step => {
		const { handle } = setup({ step });
		fireEvent.keyDown(handle, { key: 'ArrowLeft' });
		expect(handle).toHaveAttribute('aria-valuenow', '316');
		expect(warn).toHaveBeenCalledTimes(1);
		expect(warn.mock.calls[0]?.[0]).toMatch(/step must be a positive number/);
	});
});

describe('ResizeHandle lifecycle', () => {
	it('registers nothing on the window', () => {
		const add = vi.spyOn(window, 'addEventListener');
		setup();
		expect(add).not.toHaveBeenCalled();
	});

	it('does not call onChange after an unmount in the middle of a drag', () => {
		const { handle, onChange } = setup();
		fireEvent.pointerDown(handle, { clientX: 500, pointerId: 1 });
		cleanup();
		fireEvent.pointerMove(window, { clientX: 400, pointerId: 1 });
		expect(onChange).not.toHaveBeenCalled();
	});
});
