/**
 * @fork
 * @upstream none
 * @lacks a plain danger box with role alert and a single text line, without the title and message pair of the chart failure notice
 * @considered Notice, Text, Card
 */
export function MissingTargetNotice({ children }: { children: string }) {
	return (
		<div role="alert" className="rounded-lg border border-danger bg-danger-bg p-4 text-sm text-danger-text">
			{children}
		</div>
	);
}
