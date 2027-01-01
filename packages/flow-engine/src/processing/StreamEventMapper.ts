/**
 * StreamEventMapper
 *
 * Maps StreamJsonEvent objects from Claude CLI stream-json output
 * to LiveLogEntry objects for display in the web UI.
 */
import type { LiveLogEntry } from '../types';
import type { StreamJsonEvent } from './StreamJsonParser';

// Maximum entries per step to prevent memory issues
const MAX_LIVE_LOG_ENTRIES = 1000;

/**
 * Maps stream events to LiveLogEntry objects with smart filtering
 */
export class StreamEventMapper {
	private counter = 0;
	private readonly stepId: string;
	/** Unknown event types already reported, so one new type cannot flood the log. */
	private readonly warnedUnknownTypes = new Set<string>();

	constructor(stepId: string) {
		this.stepId = stepId;
	}

	/** Reports an unrecognized stream event type once per type. */
	private warnUnknownEventTypeOnce(eventType: string): void {
		if (this.warnedUnknownTypes.has(eventType)) {
			return;
		}
		this.warnedUnknownTypes.add(eventType);
		console.warn(
			`[StreamEventMapper] Unknown stream event type "${eventType}" for step "${this.stepId}" -- not displayable, filtered out. The CLI stream-json schema may have changed.`
		);
	}

	/**
	 * Map a stream event to zero or more LiveLogEntry objects.
	 * Returns an empty array for events that should be filtered out.
	 * Returns multiple entries for OpenCode tool_use events (input + output).
	 */
	map(event: StreamJsonEvent): LiveLogEntry[] {
		switch (event.type) {
			case 'system': {
				const e = this.mapSystemEvent(event);
				return [e];
			}
			case 'assistant': {
				const e = this.mapAssistantEvent(event);
				return e ? [e] : [];
			}
			case 'user': {
				const e = this.mapUserEvent(event);
				return e ? [e] : [];
			}
			case 'result': {
				const e = this.mapResultEvent(event);
				return [e];
			}
			// hook events are emitted when --include-hook-events is passed.
			// NOTE: the exact schema has not been verified against a live Claude run.
			// Observed structure (tentative): { type: "hook_event", hook: { type, matcher }, tool_name?, timing? }
			case 'hook_event': {
				const e = this.mapHookEvent(event);
				return [e];
			}
			// OpenCode emits 'text' events for streamed assistant text chunks
			case 'text': {
				const text = event.data.text as string | undefined;
				if (!text) {
					return [];
				}
				return [
					{
						id: this.nextId(),
						timestamp: Date.now(),
						level: 'info',
						message: text,
						eventType: 'assistant_text',
					},
				];
			}
			// OpenCode emits 'tool_use' events after tool completion with both input + output
			case 'tool_use': {
				const tool = (event.data.tool as string | undefined) ?? 'unknown';
				const input = event.data.input;
				const output = (event.data.output as string | undefined) ?? '';
				const inputSummary = this.summarizeToolInput(input);
				const entries: LiveLogEntry[] = [
					{
						id: this.nextId(),
						timestamp: Date.now(),
						level: 'warning',
						message: `${tool}(${inputSummary})`,
						eventType: 'tool_use',
						metadata: { toolName: tool, input },
					},
				];
				if (output) {
					entries.push({
						id: this.nextId(),
						timestamp: Date.now(),
						level: 'debug',
						message: output,
						eventType: 'tool_result',
						metadata: { toolName: tool },
					});
				}
				return entries;
			}
			// The other top-level types of the Agent SDK's SDKMessage union: shown only when they tell the reader something
			case 'tool_progress':
				return this.mapToolProgressEvent(event);
			case 'rate_limit_event':
				return this.mapRateLimitEvent(event);
			case 'auth_status':
				return this.mapAuthStatusEvent(event);
			case 'tool_use_summary':
				return [this.entry('debug', String(event.data.summary), 'system')];
			case 'stream_event':
			case 'prompt_suggestion':
			case 'conversation_reset':
				return [];
			// Deliberate exception to the "switch default must throw" rule: event.type comes from
			// the Claude/OpenCode CLI stream-json output, i.e. an external schema we do not own.
			// New event types appear as those CLIs evolve. Throwing would kill the stdout handler
			// in ModelStepExecutor (which does not wrap map() in a try/catch) and abort the step,
			// so an unknown type is filtered out instead -- but never silently: it is reported
			// once per type so a schema change is visible rather than swallowed.
			// violations-suppress: ts/no-switch-default-break event.type is external CLI data; an unknown type is reported and filtered, not fatal
			default:
				this.warnUnknownEventTypeOnce(event.type);
				return [];
		}
	}

	/**
	 * Apply cap to liveLogEntries array, dropping oldest debug entries first
	 */
	static capEntries(entries: LiveLogEntry[]): LiveLogEntry[] {
		if (entries.length <= MAX_LIVE_LOG_ENTRIES) {
			return entries;
		}

		// Separate debug and non-debug entries
		const debugEntries = entries.filter(e => e.level === 'debug');
		const nonDebugEntries = entries.filter(e => e.level !== 'debug');

		// If removing all debug entries is enough, keep all non-debug + some debug
		if (nonDebugEntries.length <= MAX_LIVE_LOG_ENTRIES) {
			const remainingSlots = MAX_LIVE_LOG_ENTRIES - nonDebugEntries.length;
			// Keep the most recent debug entries
			const keptDebug = debugEntries.slice(-remainingSlots);
			// Merge and sort by timestamp
			return [...nonDebugEntries, ...keptDebug].sort((a, b) => a.timestamp - b.timestamp);
		}

		// Even non-debug exceeds cap -- keep most recent entries
		return entries.slice(-MAX_LIVE_LOG_ENTRIES);
	}

	private entry(level: LiveLogEntry['level'], message: string, eventType: LiveLogEntry['eventType']): LiveLogEntry {
		return { id: this.nextId(), timestamp: Date.now(), level, message, eventType };
	}

	/** Heartbeats only say the tool is still running; a subagent waiting on an API retry is worth a line. */
	private mapToolProgressEvent(event: StreamJsonEvent): LiveLogEntry[] {
		const retry = event.data.subagent_retry as
			| { attempt?: number; max_retries?: number; error_category?: string }
			| undefined;
		if (!retry) {
			return [];
		}
		const message = `Subagent waiting to retry (attempt ${String(retry.attempt)}/${String(retry.max_retries)}): ${String(retry.error_category)}`;
		return [this.entry('warning', message, 'system')];
	}

	private mapRateLimitEvent(event: StreamJsonEvent): LiveLogEntry[] {
		const info = event.data.rate_limit_info as { status?: string; resetsAt?: number } | undefined;
		if (info?.status === 'allowed') {
			return [];
		}
		// resetsAt is in seconds since the epoch
		const reset = info?.resetsAt === undefined ? '' : `, resets at ${new Date(info.resetsAt * 1000).toISOString()}`;
		return [this.entry('warning', `Rate limit: ${String(info?.status)}${reset}`, 'system')];
	}

	private mapAuthStatusEvent(event: StreamJsonEvent): LiveLogEntry[] {
		const error = event.data.error as string | undefined;
		return error ? [this.entry('warning', `Authentication failed: ${error}`, 'system')] : [];
	}

	private nextId(): string {
		return `${this.stepId}-live-${this.counter++}`;
	}

	private mapSystemEvent(event: StreamJsonEvent): LiveLogEntry {
		const data = event.data;

		// A compaction actually happened -- logged by default (no step config needed) so a
		// flow author can see context was trimmed, and by how much, without reading
		// Claude's own log file. pre_tokens/post_tokens/duration_ms are Claude's own fields.
		if (event.subtype === 'compact_boundary') {
			const meta = data.compact_metadata ?? {};
			return {
				id: this.nextId(),
				timestamp: Date.now(),
				level: 'info',
				message: `Context compacted (${String(meta['trigger'] ?? 'unknown')} trigger): ${String(meta['pre_tokens'] ?? '?')} -> ${String(meta['post_tokens'] ?? '?')} tokens`,
				eventType: 'compact_boundary',
				metadata: meta,
			};
		}

		// A compaction was attempted and failed -- Claude then proceeds with the full,
		// uncompacted context (a huge first prompt is never retried smaller), so this is
		// worth a warning rather than silently falling through to the generic branch below.
		if (data.compact_result === 'failed') {
			return {
				id: this.nextId(),
				timestamp: Date.now(),
				level: 'warning',
				message: `Context compaction failed (${String(data.compact_error ?? 'unknown reason')}) -- continuing with the full, uncompacted context.`,
				eventType: 'compact_failed',
				metadata: { raw: data },
			};
		}

		const model = data.model || 'unknown';
		const tools = data.tools;
		const toolCount = Array.isArray(tools) ? tools.length : 0;

		return {
			id: this.nextId(),
			timestamp: Date.now(),
			level: 'debug',
			message: `Session: ${model}, ${toolCount} tools`,
			eventType: 'system',
			metadata: { model, toolCount, raw: data },
		};
	}

	private mapAssistantEvent(event: StreamJsonEvent): LiveLogEntry | null {
		const content = event.data.message?.content;
		if (!Array.isArray(content) || content.length === 0) {
			return null;
		}

		const firstBlock = content[0];

		if (firstBlock.type === 'text') {
			const text = firstBlock.text || '';

			return {
				id: this.nextId(),
				timestamp: Date.now(),
				level: 'info',
				message: `Claude: ${text}`,
				eventType: 'assistant_text',
			};
		}

		if (firstBlock.type === 'tool_use') {
			const toolName = firstBlock.name || 'unknown';
			const input = firstBlock.input;
			const inputSummary = this.summarizeToolInput(input);

			return {
				id: this.nextId(),
				timestamp: Date.now(),
				level: 'warning',
				message: `Tool: ${toolName}(${inputSummary})`,
				eventType: 'tool_use',
				metadata: { toolName, input },
			};
		}

		return null;
	}

	private mapUserEvent(event: StreamJsonEvent): LiveLogEntry | null {
		const content = event.data.message?.content;
		if (!Array.isArray(content) || content.length === 0) {
			return null;
		}

		const firstBlock = content[0];

		if (firstBlock.type === 'tool_result') {
			const toolUseId = firstBlock.tool_use_id || 'unknown';
			const resultContent =
				typeof firstBlock.content === 'string' ? firstBlock.content : JSON.stringify(firstBlock.content);

			return {
				id: this.nextId(),
				timestamp: Date.now(),
				level: 'debug',
				message: `Tool result [${toolUseId}]: ${resultContent}`,
				eventType: 'tool_result',
				metadata: { toolUseId },
			};
		}

		return null;
	}

	private mapResultEvent(event: StreamJsonEvent): LiveLogEntry {
		const data = event.data;
		const numTurns = data.num_turns ?? '?';
		// Claude's native stream-json names this `total_cost_usd`; OpenCode/Codex synthesize `cost_usd` instead.
		const costUsd = data.total_cost_usd ?? data.cost_usd;
		const cost = costUsd != null ? `$${costUsd}` : '$?';
		const durationSeconds = data.duration_ms != null ? `${(data.duration_ms / 1000).toFixed(1)}s` : '?s';
		const resultText = data.result || '';

		return {
			id: this.nextId(),
			timestamp: Date.now(),
			level: 'info',
			message: `Completed: ${numTurns} turns, ${cost} USD, ${durationSeconds}`,
			eventType: 'result',
			metadata: { numTurns, cost: costUsd, durationMs: data.duration_ms, resultText },
		};
	}

	// Schema assumed from Claude Code source. Verify with --include-hook-events on a real run if behavior is unexpected.
	private mapHookEvent(event: StreamJsonEvent): LiveLogEntry {
		const data = event.data;
		// NOTE: schema is tentative -- not verified against a live Claude run.
		// data.hook?.type is expected to be 'PreToolUse' or 'PostToolUse'.
		const hookType: string = data.hook?.type ?? data.hook_type ?? 'unknown';
		const toolName: string = data.tool_name ?? 'unknown';

		return {
			id: this.nextId(),
			timestamp: Date.now(),
			level: 'debug',
			message: `Hook [${hookType}]: ${toolName}`,
			eventType: 'hook_event',
			metadata: { hookType, toolName, raw: data },
		};
	}

	/**
	 * Create a short summary of tool input for log display.
	 * File paths are shown in full (or smartly truncated to keep the filename visible).
	 */
	private summarizeToolInput(input: unknown): string {
		if (!input || typeof input !== 'object') {
			return '';
		}

		const keys = Object.keys(input);
		if (keys.length === 0) {
			return '';
		}

		// Show first few key=value pairs
		const parts: string[] = [];
		let totalLength = 0;

		for (const key of keys) {
			if (totalLength > 300) {
				parts.push('...');
				break;
			}

			const value = Reflect.get(input, key);
			let valueStr: string;
			if (typeof value === 'string') {
				valueStr = this.truncateValue(key, value);
			} else {
				valueStr = JSON.stringify(value);
				if (valueStr.length > 80) {
					valueStr = valueStr.substring(0, 80) + '...';
				}
			}

			const part = `${key}=${valueStr}`;
			parts.push(part);
			totalLength += part.length;
		}

		return parts.join(', ');
	}

	/**
	 * Truncate a value for display.
	 * File paths are never truncated -- they're critical for understanding what happened.
	 */
	private truncateValue(key: string, value: string): string {
		// Never truncate file paths -- the full path is essential context
		const isPathKey = /path|file|dir/i.test(key);
		if (isPathKey) {
			return value;
		}

		if (value.length > 120) {
			return value.substring(0, 120) + '...';
		}
		return value;
	}
}
