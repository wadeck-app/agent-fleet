import { Text, Tooltip } from '@wadeck-app/dsl-ui';

import type { LogLevel } from '../commons/LogLevel.js';

// @formatter:off
const LEVEL_TONE: Record<LogLevel, 'muted' | 'info' | 'warning' | 'danger'> = {
	debug: 'muted',
	info: 'info',
	warning: 'warning',
	error: 'danger',
};
// @formatter:on

/** Short code of a level (DBG, INF...) coloured by the level; the level is its dsl-ui Tooltip. */
export function LevelCode({ level, text }: { level: LogLevel; text: string }) {
	return (
		<Tooltip content={level}>
			<Text mono weight="semibold" tone={LEVEL_TONE[level]} text={text} />
		</Tooltip>
	);
}
