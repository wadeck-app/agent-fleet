/**
 * @fork
 * @upstream none
 * @lacks a monospace bold level code coloured by log level (debug, info, warning, error); Text and Badge have no per-level text colour
 * @considered Text, Badge, Tooltip
 */
import type { LogLevel } from '../LogStreamProps.js';

// @formatter:off
const LEVEL_CLASS: Record<LogLevel, string> = {
	debug: 'text-muted',
	info: 'text-info-text',
	warning: 'text-warning-text',
	error: 'text-danger-text',
};
// @formatter:on

/** Short code of a level (DBG, INF...), `level` is the tooltip and picks the colour. */
export function LevelCode({ level, text }: { level: LogLevel; text: string }) {
	return (
		<span className={`font-mono font-semibold ${LEVEL_CLASS[level]}`} title={level}>
			{text}
		</span>
	);
}
