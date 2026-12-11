import { createHash } from 'node:crypto';

export interface LogEntryIdentity {
	timestamp: string;
	level: string;
	stepId: string;
	message: string;
}

/**
 * Gives each line an `id` made of what the line says, not of its place in the page: a table that remembers an opened
 * row by its id (DataTable `rowKey`) keeps the same line open when a filter removes the lines before it. Two identical
 * lines (same time, level, step, message) are told apart by their order of appearance.
 */
export function withEntryIds<E extends LogEntryIdentity>(entries: E[]): (E & { id: string })[] {
	const seen = new Map<string, number>();
	return entries.map(entry => {
		const digest = createHash('sha1')
			.update(JSON.stringify([entry.timestamp, entry.level, entry.stepId, entry.message]))
			.digest('hex')
			.slice(0, 16);
		const occurrence = seen.get(digest) ?? 0;
		seen.set(digest, occurrence + 1);
		return { ...entry, id: `${digest}-${occurrence}` };
	});
}
