import { useEffect, useRef } from 'react';
import type { KeyboardEvent, PointerEvent as ReactPointerEvent } from 'react';

import { reportOnce } from './ReportOnce.js';

const DEFAULT_STEP = 16;
// Shift + arrow moves this many steps at once.
const SHIFT_FACTOR = 4;
// Written out in full: Tailwind finds classes by scanning source text.
const BASE_CLASS =
	'absolute inset-y-0 z-10 w-1.5 touch-none select-none cursor-col-resize rounded bg-border opacity-0 hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-none';
const EDGE_CLASS = { left: 'left-0', right: 'right-0' } as const;
const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));

export interface ResizeHandleProps {
	/** Accessible name of the separator, e.g. "Resize the side panel". */
	label: string;
	/** Current size of the resized panel, in px (or the unit named by `unit`). Controlled: the handle never keeps its own copy. */
	value: number;
	min: number;
	max: number;
	/** Called with the new size, only when it differs from `value`. */
	onChange: (value: number) => void;
	/** The edge of the panel the handle sits on: dragging it away from the panel (left edge: to the left) widens the panel. */
	edge: 'left' | 'right';
	/** Size restored by a double-click; without it a double-click does nothing. Clamped to `min`..`max`. */
	defaultValue?: number;
	/** Size change of one arrow key press; Shift multiplies it by 4. @default 16 */
	step?: number;
	/** Unit announced after the value ("320px"). Pointer movement is always in px, so keep px unless `value` is scaled by the caller. @default 'px' */
	unit?: string;
	/** Placement classes from the caller, such as `hidden lg:block` to hide the handle where the panel is not docked. */
	className?: string;
}

/**
 * A focusable vertical separator (the "window splitter" pattern) on one edge of a panel that the user can resize. The
 * handle is positioned absolutely: put it in a `relative` container the size of the panel.
 * Pointer: the pointer is captured on press, so a drag keeps following it over an iframe or a field.
 * Keys: the arrows move by `step` (Shift: by four steps), Home and End go to the limits. Double-click: back to `defaultValue`.
 * Odd input does not crash: `min >= max` or a non-finite number disables the handle, a `value` outside the limits is shown clamped; each is reported once.
 *
 * @dsl-view-candidate status: incubating
 */
export function ResizeHandle({
	label,
	value,
	min,
	max,
	onChange,
	edge,
	defaultValue,
	step = DEFAULT_STEP,
	unit = 'px',
	className,
}: ResizeHandleProps) {
	const drag = useRef<{ pointerId: number; startX: number; startValue: number } | undefined>(undefined);
	const finite = Number.isFinite(value) && Number.isFinite(min) && Number.isFinite(max);
	const usable = finite && min < max;
	const stepUsable = Number.isFinite(step) && step > 0;
	const shown = usable ? clamp(value, min, max) : undefined;
	useEffect(() => {
		if (!finite) {
			reportOnce(
				`[ResizeHandle] "${label}": value, min and max must be finite numbers (got ${value}, ${min}, ${max}); the handle is disabled.`
			);
		} else if (min >= max) {
			reportOnce(
				`[ResizeHandle] "${label}": min (${min}) must be lower than max (${max}); the handle is disabled.`
			);
		} else if (value < min || value > max) {
			reportOnce(
				`[ResizeHandle] "${label}": value ${value} is outside ${min}..${max}; it is shown as ${clamp(value, min, max)}.`
			);
		}
		if (!stepUsable) {
			reportOnce(
				`[ResizeHandle] "${label}": step must be a positive number (got ${step}); using ${DEFAULT_STEP}.`
			);
		}
	}, [finite, label, min, max, value, step, stepUsable]);

	// A panel on the right of its handle (handle on its left edge) grows when the pointer moves left.
	const direction = edge === 'left' ? -1 : 1;
	const emit = (next: number) => {
		if (shown !== undefined && next !== shown) {
			onChange(next);
		}
	};
	const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
		if (shown === undefined || event.button !== 0) {
			return;
		}
		event.preventDefault();
		event.currentTarget.setPointerCapture(event.pointerId);
		drag.current = { pointerId: event.pointerId, startX: event.clientX, startValue: shown };
	};
	const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
		const current = drag.current;
		if (current === undefined || event.pointerId !== current.pointerId) {
			return;
		}
		emit(clamp(current.startValue + direction * (event.clientX - current.startX), min, max));
	};
	const endDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
		const current = drag.current;
		if (current === undefined || event.pointerId !== current.pointerId) {
			return;
		}
		drag.current = undefined;
		if (event.currentTarget.hasPointerCapture(current.pointerId)) {
			event.currentTarget.releasePointerCapture(current.pointerId);
		}
	};
	const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
		if (shown === undefined || event.altKey || event.ctrlKey || event.metaKey) {
			return;
		}
		const amount = (stepUsable ? step : DEFAULT_STEP) * (event.shiftKey ? SHIFT_FACTOR : 1);
		// The arrow that points away from the panel widens it.
		const widenKey = edge === 'left' ? 'ArrowLeft' : 'ArrowRight';
		const narrowKey = edge === 'left' ? 'ArrowRight' : 'ArrowLeft';
		const targets: Record<string, number> = {
			[widenKey]: shown + amount,
			[narrowKey]: shown - amount,
			Home: min,
			End: max,
		};
		const target = targets[event.key];
		if (target !== undefined) {
			event.preventDefault();
			emit(clamp(target, min, max));
		}
	};
	const onDoubleClick = () => {
		if (defaultValue !== undefined && Number.isFinite(defaultValue)) {
			emit(clamp(defaultValue, min, max));
		}
	};
	return (
		<div
			role="separator"
			aria-label={label}
			aria-orientation="vertical"
			aria-valuenow={shown}
			aria-valuemin={usable ? min : undefined}
			aria-valuemax={usable ? max : undefined}
			aria-valuetext={shown === undefined ? undefined : `${shown}${unit}`}
			aria-disabled={usable ? undefined : true}
			tabIndex={usable ? 0 : -1}
			onPointerDown={onPointerDown}
			onPointerMove={onPointerMove}
			onPointerUp={endDrag}
			onPointerCancel={endDrag}
			onLostPointerCapture={endDrag}
			onDoubleClick={onDoubleClick}
			onKeyDown={onKeyDown}
			className={`${BASE_CLASS} ${EDGE_CLASS[edge]}${className === undefined ? '' : ` ${className}`}`}
		/>
	);
}
