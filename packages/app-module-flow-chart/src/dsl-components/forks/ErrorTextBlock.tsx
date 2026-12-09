import { CopyButton } from '@wadeck-app/dsl-ui';

/**
 * @fork
 * @upstream none
 * @lacks an error landmark with an optional red heading, a copy button and a scrollable monospace red block with a height cap given by the caller; Notice has no copy button nor height cap
 * @considered Notice, Text, Card, Section
 */
// Written out in full: Tailwind finds classes by scanning source text. The height cap comes from the density.
const ERROR_BLOCK_CLASS =
	'overflow-auto whitespace-pre-wrap [overflow-wrap:anywhere] rounded-md border border-danger bg-danger-bg p-2 font-mono text-xs text-danger-text';

export function ErrorTextBlock({
	error,
	heightClass,
	showHeading,
}: {
	error: string;
	heightClass: string;
	showHeading: boolean;
}) {
	return (
		<section aria-label="Error">
			<div className="mb-1 flex flex-wrap items-center justify-between gap-2">
				{showHeading ? <div className="text-xs font-semibold text-danger-text">Error</div> : <span />}
				<CopyButton text={error} label="Copy error" />
			</div>
			<pre className={`${heightClass} ${ERROR_BLOCK_CLASS}`} aria-label="Error text">
				{error}
			</pre>
		</section>
	);
}
