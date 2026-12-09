/**
 * @fork
 * @upstream none
 * @lacks a thin track with an offset, coloured segment given in percent (a timeline span); no dsl-ui component draws a positioned segment
 * @considered Badge, Divider, Text
 */

/** A 8rem track with a segment starting at `left` percent and `width` percent wide, filled with `color`. */
export function SpanBar({ left, width, color }: { left: number; width: number; color: string }) {
	return (
		<span className="block h-1.5 w-32 rounded bg-muted-bg">
			<span
				className="block h-1.5 rounded"
				style={{
					marginLeft: `${left}%`,
					width: `${width}%`,
					backgroundColor: color,
				}}
			/>
		</span>
	);
}
