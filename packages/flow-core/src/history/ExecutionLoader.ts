import * as fs from 'node:fs';
import * as path from 'node:path';

import { errorMessage } from '../errors.js';
import type { ExecutionState } from '../execution/ExecutionState.js';

/** An execution file that could not be used, with the reason a user can act on. */
export interface SkippedExecutionFile {
	file: string;
	reason: string;
}

export interface ExecutionReport {
	/** Valid records, newest first. */
	executions: ExecutionState[];
	skipped: SkippedExecutionFile[];
}

/** What a slow load measured: enough to tell a large store from a few huge records or a slow disk. */
export interface SlowLoadDetails {
	totalMs: number;
	readMs: number;
	parseMs: number;
	sortMs: number;
	files: number;
	totalBytes: number;
	largestFile: string | undefined;
	largestBytes: number;
}

export interface LoadOptions {
	/** A load slower than this is reported through `onSlowLoad`. Default {@link DEFAULT_SLOW_LOAD_MS}. */
	slowLoadMs?: number;
	/** Told once per slow load. Default: a one-line warning on stderr that names the measures and `flow prune`. */
	onSlowLoad?: (details: SlowLoadDetails) => void;
	/** Monotonic milliseconds; tests inject one. */
	clock?: () => number;
}

/** Above this a listing is slow enough for a user to notice (history and the executions pages call the loader on every request). */
export const DEFAULT_SLOW_LOAD_MS = 2000;

/** The default report of a slow load: what was measured and the action that shortens it. */
export function describeSlowLoad(details: SlowLoadDetails): string {
	const mib = (bytes: number): string => (bytes / (1024 * 1024)).toFixed(1);
	const ms = (value: number): string => String(Math.round(value));
	const largest =
		details.largestFile === undefined ? '' : `; largest ${details.largestFile} (${mib(details.largestBytes)} MiB)`;
	return (
		`Loading ${String(details.files)} execution records (${mib(details.totalBytes)} MiB) took ${ms(details.totalMs)} ms ` +
		`(read ${ms(details.readMs)} ms, parse ${ms(details.parseMs)} ms, sort ${ms(details.sortMs)} ms)${largest}. ` +
		'Fewer or smaller records make it faster: flow prune --before <date> --dry-run lists what could go.'
	);
}

/**
 * Loads every execution record of `executionsDir`, newest first, and reports the files it could not use
 * (unreadable, not JSON, no executionId, no steps object) instead of hiding them.
 * A missing directory is an empty history. A load slower than `options.slowLoadMs` is reported with what it measured.
 */
export function loadExecutionReport(executionsDir: string, options: LoadOptions = {}): ExecutionReport {
	if (!fs.existsSync(executionsDir)) {
		return { executions: [], skipped: [] };
	}
	const clock = options.clock ?? (() => performance.now());
	const startedAtMs = clock();
	let readMs = 0;
	let parseMs = 0;
	let files = 0;
	let totalBytes = 0;
	let largestFile: string | undefined;
	let largestBytes = 0;
	const executions: ExecutionState[] = [];
	const skipped: SkippedExecutionFile[] = [];
	for (const name of fs.readdirSync(executionsDir)) {
		if (!name.endsWith('.json')) {
			continue;
		}
		const file = path.join(executionsDir, name);
		let raw: string;
		const readStartedMs = clock();
		try {
			raw = fs.readFileSync(file, 'utf8');
			readMs += clock() - readStartedMs;
			files++;
			totalBytes += raw.length;
			if (raw.length > largestBytes) {
				largestBytes = raw.length;
				largestFile = file;
			}
		} catch (err) {
			skipped.push({ file, reason: `unreadable: ${errorMessage(err)}` });
			continue;
		}
		let rec: ExecutionState;
		const parseStartedMs = clock();
		try {
			rec = JSON.parse(raw) as ExecutionState;
			parseMs += clock() - parseStartedMs;
		} catch (err) {
			skipped.push({ file, reason: `not valid JSON: ${errorMessage(err)}` });
			continue;
		}
		if (!rec || !rec.executionId) {
			skipped.push({ file, reason: "missing 'executionId'" });
			continue;
		}
		// Readers iterate `steps` unconditionally: a record without it would turn one damaged file into a failure of the whole listing.
		if (typeof rec.steps !== 'object' || rec.steps === null) {
			skipped.push({ file, reason: "missing 'steps' object" });
			continue;
		}
		executions.push(rec);
	}
	const sortStartedMs = clock();
	executions.sort((a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime());
	const endedAtMs = clock();
	const totalMs = endedAtMs - startedAtMs;
	if (totalMs > (options.slowLoadMs ?? DEFAULT_SLOW_LOAD_MS)) {
		const details: SlowLoadDetails = {
			totalMs,
			readMs,
			parseMs,
			sortMs: endedAtMs - sortStartedMs,
			files,
			totalBytes,
			largestFile,
			largestBytes,
		};
		(options.onSlowLoad ?? (slow => console.error(describeSlowLoad(slow))))(details);
	}
	return { executions, skipped };
}

/** The valid records only; use {@link loadExecutionReport} when the caller can tell the user about skipped files. */
export function loadExecutions(executionsDir: string): ExecutionState[] {
	return loadExecutionReport(executionsDir).executions;
}

/** One-line, actionable warning for skipped files; undefined when there is nothing to warn about. */
export function describeSkippedExecutions(skipped: readonly SkippedExecutionFile[]): string | undefined {
	const [first, ...rest] = skipped;
	if (!first) {
		return undefined;
	}
	if (rest.length === 0) {
		return `1 execution file skipped: ${first.file} (${first.reason}). Fix or delete it.`;
	}
	return `${skipped.length} execution files skipped; first: ${first.file} (${first.reason}), and ${rest.length} more. Fix or delete them.`;
}
