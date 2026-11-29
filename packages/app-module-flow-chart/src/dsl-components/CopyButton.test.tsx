import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { CopyButton } from './CopyButton.js';
import { resetReportedMessages } from './ReportOnce.js';

function stubClipboard(writeText: (text: string) => Promise<void>) {
	vi.stubGlobal('navigator', { clipboard: { writeText } });
}

// Lets the promise of the clipboard settle and React render the result, without moving the fake clock.
async function flush() {
	await act(async () => {
		await Promise.resolve();
	});
}

let warn: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
	resetReportedMessages();
	warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
	vi.useFakeTimers();
});

afterEach(() => {
	cleanup();
	vi.useRealTimers();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

describe('CopyButton default look', () => {
	it('is an enabled button named Copy', () => {
		stubClipboard(vi.fn());
		render(<CopyButton text="hello" />);
		expect(screen.getByRole('button', { name: 'Copy' })).toBeEnabled();
		expect(screen.queryByRole('alert')).toBeNull();
		expect(warn).not.toHaveBeenCalled();
	});

	it('shows the label given', () => {
		stubClipboard(vi.fn());
		render(<CopyButton text="hello" label="Copy value" />);
		expect(screen.getByRole('button', { name: 'Copy value' })).toBeInTheDocument();
	});
});

describe('CopyButton success', () => {
	it('puts the exact text on the clipboard and shows Copied', async () => {
		const writeText = vi.fn().mockResolvedValue(undefined);
		stubClipboard(writeText);
		render(<CopyButton text={'line 1\nline 2 '} label="Copy log" />);
		fireEvent.click(screen.getByRole('button', { name: 'Copy log' }));
		await flush();
		expect(writeText).toHaveBeenCalledTimes(1);
		expect(writeText).toHaveBeenCalledWith('line 1\nline 2 ');
		expect(screen.getByRole('button', { name: 'Copied' })).toBeInTheDocument();
		expect(screen.queryByRole('alert')).toBeNull();
	});

	it('uses copiedLabel', async () => {
		stubClipboard(vi.fn().mockResolvedValue(undefined));
		render(<CopyButton text="x" copiedLabel="Done" />);
		fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
		await flush();
		expect(screen.getByRole('button', { name: 'Done' })).toBeInTheDocument();
	});

	it('goes back to the label after resetAfterMs (2000 by default), not before', async () => {
		stubClipboard(vi.fn().mockResolvedValue(undefined));
		render(<CopyButton text="x" />);
		fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
		await flush();
		act(() => {
			vi.advanceTimersByTime(1999);
		});
		expect(screen.getByRole('button', { name: 'Copied' })).toBeInTheDocument();
		act(() => {
			vi.advanceTimersByTime(1);
		});
		expect(screen.getByRole('button', { name: 'Copy' })).toBeInTheDocument();
	});

	it('uses the resetAfterMs given', async () => {
		stubClipboard(vi.fn().mockResolvedValue(undefined));
		render(<CopyButton text="x" resetAfterMs={500} />);
		fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
		await flush();
		act(() => {
			vi.advanceTimersByTime(500);
		});
		expect(screen.getByRole('button', { name: 'Copy' })).toBeInTheDocument();
	});

	it('resetAfterMs 0 keeps Copied, and starts no timer', async () => {
		stubClipboard(vi.fn().mockResolvedValue(undefined));
		render(<CopyButton text="x" resetAfterMs={0} />);
		fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
		await flush();
		expect(vi.getTimerCount()).toBe(0);
		act(() => {
			vi.advanceTimersByTime(60_000);
		});
		expect(screen.getByRole('button', { name: 'Copied' })).toBeInTheDocument();
	});

	it('a second copy restarts the countdown', async () => {
		stubClipboard(vi.fn().mockResolvedValue(undefined));
		render(<CopyButton text="x" />);
		fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
		await flush();
		act(() => {
			vi.advanceTimersByTime(1500);
		});
		fireEvent.click(screen.getByRole('button', { name: 'Copied' }));
		await flush();
		act(() => {
			vi.advanceTimersByTime(1500);
		});
		expect(screen.getByRole('button', { name: 'Copied' })).toBeInTheDocument();
		act(() => {
			vi.advanceTimersByTime(500);
		});
		expect(screen.getByRole('button', { name: 'Copy' })).toBeInTheDocument();
	});

	it('forgets Copied when the text changes', async () => {
		stubClipboard(vi.fn().mockResolvedValue(undefined));
		const view = render(<CopyButton text="first" resetAfterMs={0} />);
		fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
		await flush();
		view.rerender(<CopyButton text="second" resetAfterMs={0} />);
		expect(screen.getByRole('button', { name: 'Copy' })).toBeInTheDocument();
	});
});

describe('CopyButton failure', () => {
	it('shows the reason of a rejected write in an alert next to the button, and keeps the label', async () => {
		stubClipboard(() => Promise.reject(new Error('Document is not focused')));
		render(<CopyButton text="x" />);
		fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
		await flush();
		expect(screen.getByRole('alert')).toHaveTextContent('Copy failed: Document is not focused');
		expect(screen.getByRole('button', { name: 'Copy' })).toBeEnabled();
	});

	it('shows a rejection that is not an Error as text', async () => {
		stubClipboard(() => Promise.reject('denied'));
		render(<CopyButton text="x" />);
		fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
		await flush();
		expect(screen.getByRole('alert')).toHaveTextContent('Copy failed: denied');
	});

	it('shows the failure when writeText throws before returning a promise', async () => {
		stubClipboard(() => {
			throw new Error('blocked by policy');
		});
		render(<CopyButton text="x" />);
		fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
		await flush();
		expect(screen.getByRole('alert')).toHaveTextContent('Copy failed: blocked by policy');
	});

	it('explains how to proceed when there is no clipboard API', async () => {
		vi.stubGlobal('navigator', {});
		render(<CopyButton text="x" />);
		fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
		await flush();
		expect(screen.getByRole('alert')).toHaveTextContent(
			/Copy failed: the clipboard is only available on https or localhost.*copy it by hand/
		);
	});

	it('uses failureLabel', async () => {
		stubClipboard(() => Promise.reject(new Error('no')));
		render(<CopyButton text="x" failureLabel="Could not copy" />);
		fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
		await flush();
		expect(screen.getByRole('alert')).toHaveTextContent('Could not copy: no');
	});

	it('removes the alert by the next successful copy', async () => {
		const writeText = vi.fn().mockRejectedValueOnce(new Error('no')).mockResolvedValue(undefined);
		stubClipboard(writeText);
		render(<CopyButton text="x" />);
		fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
		await flush();
		expect(screen.getByRole('alert')).toBeInTheDocument();
		fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
		await flush();
		expect(screen.queryByRole('alert')).toBeNull();
		expect(screen.getByRole('button', { name: 'Copied' })).toBeInTheDocument();
	});

	it('does not start the Copied countdown', async () => {
		stubClipboard(() => Promise.reject(new Error('no')));
		render(<CopyButton text="x" />);
		fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
		await flush();
		expect(vi.getTimerCount()).toBe(0);
	});
});

describe('CopyButton empty text', () => {
	it('is disabled with a reason, never touches the clipboard, and warns once', () => {
		const writeText = vi.fn();
		stubClipboard(writeText);
		const view = render(<CopyButton text="" />);
		const button = screen.getByRole('button', { name: 'Copy' });
		expect(button).toBeDisabled();
		fireEvent.click(button);
		view.rerender(<CopyButton text="" />);
		expect(writeText).not.toHaveBeenCalled();
		expect(warn).toHaveBeenCalledTimes(1);
		expect(warn.mock.calls[0]?.[0]).toMatch(/"Copy": text is empty/);
	});

	it('is enabled again once there is text', () => {
		stubClipboard(vi.fn());
		const view = render(<CopyButton text="" />);
		view.rerender(<CopyButton text="now" />);
		const button = screen.getByRole('button', { name: 'Copy' });
		expect(button).toBeEnabled();
	});

	it('copies a text that is only whitespace (it is not empty)', async () => {
		const writeText = vi.fn().mockResolvedValue(undefined);
		stubClipboard(writeText);
		render(<CopyButton text=" " />);
		fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
		await flush();
		expect(writeText).toHaveBeenCalledWith(' ');
		expect(warn).not.toHaveBeenCalled();
	});
});

describe('CopyButton odd resetAfterMs', () => {
	it.each([-1, Number.NaN, Number.POSITIVE_INFINITY])('warns once and uses 2000 for %s', async resetAfterMs => {
		stubClipboard(vi.fn().mockResolvedValue(undefined));
		render(<CopyButton text="x" resetAfterMs={resetAfterMs} />);
		expect(warn).toHaveBeenCalledTimes(1);
		expect(warn.mock.calls[0]?.[0]).toMatch(/resetAfterMs must be 0 or a positive number/);
		fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
		await flush();
		act(() => {
			vi.advanceTimersByTime(2000);
		});
		expect(screen.getByRole('button', { name: 'Copy' })).toBeInTheDocument();
	});
});

describe('CopyButton unmount', () => {
	it('clears the countdown', async () => {
		stubClipboard(vi.fn().mockResolvedValue(undefined));
		render(<CopyButton text="x" />);
		fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
		await flush();
		expect(vi.getTimerCount()).toBe(1);
		cleanup();
		expect(vi.getTimerCount()).toBe(0);
	});

	it('starts no timer when the clipboard answers after the unmount', async () => {
		let resolve!: () => void;
		stubClipboard(() => new Promise<void>(done => (resolve = done)));
		render(<CopyButton text="x" />);
		fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
		cleanup();
		resolve();
		await flush();
		expect(vi.getTimerCount()).toBe(0);
	});
});
