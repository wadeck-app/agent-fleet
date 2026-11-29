import { useEffect, useRef, useState } from 'react';

import { ButtonAction } from '@wadeck-app/dsl-ui';

import { reportOnce } from './ReportOnce.js';

const DEFAULT_RESET_AFTER_MS = 2000;
const NO_CLIPBOARD_REASON =
	'the clipboard is only available on https or localhost pages; select the text and copy it by hand';

type CopyState = { kind: 'idle' } | { kind: 'copied' } | { kind: 'failed'; reason: string };

export interface CopyButtonProps {
	/** The text put on the clipboard. Empty: the button is disabled and says so once in the console. */
	text: string;
	/** Visible text of the button. @default 'Copy' */
	label?: string;
	/** Visible text once the copy succeeded. @default 'Copied' */
	copiedLabel?: string;
	/** Back to `label` after this many ms; 0 keeps `copiedLabel` until the text changes. A negative or non-finite value is reported and the default is used. @default 2000 */
	resetAfterMs?: number;
	/** Start of the message shown next to the button when the copy fails ("Copy failed: <reason>"). @default 'Copy failed' */
	failureLabel?: string;
}

function describeFailure(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

/**
 * Copies `text` to the clipboard. The copied state goes back to the label by itself; a refusal (no permission, no
 * secure context, no clipboard API) is shown next to the button, in an alert, with the reason.
 *
 * @dsl-view-candidate status: incubating
 */
export function CopyButton({
	text,
	label = 'Copy',
	copiedLabel = 'Copied',
	resetAfterMs = DEFAULT_RESET_AFTER_MS,
	failureLabel = 'Copy failed',
}: CopyButtonProps) {
	const [state, setState] = useState<CopyState>({ kind: 'idle' });
	const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
	const mounted = useRef(true);
	const empty = text === '';
	const resetUsable = Number.isFinite(resetAfterMs) && resetAfterMs >= 0;
	const resetDelay = resetUsable ? resetAfterMs : DEFAULT_RESET_AFTER_MS;
	if (empty) {
		reportOnce(`[CopyButton] "${label}": text is empty, the button is disabled.`);
	}
	if (!resetUsable) {
		reportOnce(
			`[CopyButton] "${label}": resetAfterMs must be 0 or a positive number (got ${resetAfterMs}); using ${DEFAULT_RESET_AFTER_MS}.`
		);
	}
	useEffect(() => {
		mounted.current = true;
		return () => {
			mounted.current = false;
			clearTimeout(timer.current);
		};
	}, []);
	// "Copied" says nothing about a text that changed since.
	useEffect(() => {
		clearTimeout(timer.current);
		setState(previous => (previous.kind === 'idle' ? previous : { kind: 'idle' }));
	}, [text]);
	const settle = (next: CopyState) => {
		// The clipboard answers later: the button may be gone by then.
		if (!mounted.current) {
			return;
		}
		setState(next);
		clearTimeout(timer.current);
		if (next.kind === 'copied' && resetDelay > 0) {
			timer.current = setTimeout(() => setState({ kind: 'idle' }), resetDelay);
		}
	};
	const copy = async () => {
		try {
			if (navigator.clipboard === undefined) {
				throw new Error(NO_CLIPBOARD_REASON);
			}
			await navigator.clipboard.writeText(text);
			settle({ kind: 'copied' });
		} catch (error) {
			settle({ kind: 'failed', reason: describeFailure(error) });
		}
	};
	const copied = state.kind === 'copied';
	return (
		<span className="inline-flex items-center gap-2">
			<ButtonAction
				label={copied ? copiedLabel : label}
				variant="secondary"
				size="sm"
				disabled={empty}
				disabledReason={empty ? 'Nothing to copy' : undefined}
				onClick={() => void copy()}
			/>
			{state.kind === 'failed' && (
				<span role="alert" className="text-xs text-danger-text">
					{failureLabel}: {state.reason}
				</span>
			)}
		</span>
	);
}
