import { act, renderHook, waitFor } from '@testing-library/react';
import type { FlowGraphResult } from 'flow-core';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { REFRESH_INTERVAL_MS } from './FlowGraphLiveness.js';
import { useFlowGraph } from './FlowGraphLoader.js';
import { BUILD_GRAPH } from './testing/GraphFixtures.js';

function result(status: string): FlowGraphResult {
	return {
		graph: BUILD_GRAPH,
		flowId: 'build',
		flowName: 'Build',
		flowFile: '/f.yml',
		definition: { source: 'flow-file' },
		execution: { executionId: 'e1', status, startedAt: '2026-08-16T12:00:00.000Z', completedAt: null },
	};
}

/** The rejection the shell fetcher throws: the API's text as message, the HTTP status next to it. */
function refusal(status: number, message: string): Error {
	return Object.assign(new Error(message), { status });
}

afterEach(() => vi.useRealTimers());

describe('useFlowGraph', () => {
	it('goes from loading to ready, asking the query for the target', async () => {
		const readGraph = vi.fn().mockResolvedValue(result('completed'));
		const { result: hook } = renderHook(() => useFlowGraph(readGraph, { executionId: 'e1' }));
		expect(hook.current.state).toBe('loading');
		await waitFor(() => expect(hook.current.state).toBe('ready'));
		expect(hook.current.state === 'ready' && hook.current.result.flowName).toBe('Build');
		expect(readGraph).toHaveBeenCalledWith({ executionId: 'e1' });
	});

	it('goes to error with the message of the rejection', async () => {
		const readGraph = vi.fn().mockRejectedValue(refusal(500, 'Flow file /x.yml no longer exists.'));
		const { result: hook } = renderHook(() => useFlowGraph(readGraph, { executionId: 'zzz' }));
		await waitFor(() => expect(hook.current.state).toBe('error'));
		expect(hook.current.state === 'error' && hook.current.message).toBe('Flow file /x.yml no longer exists.');
	});

	it('goes to not-found when the API answers 404', async () => {
		const readGraph = vi.fn().mockRejectedValue(refusal(404, 'Execution zzz was not found.'));
		const { result: hook } = renderHook(() => useFlowGraph(readGraph, { executionId: 'zzz' }));
		await waitFor(() => expect(hook.current.state).toBe('not-found'));
		expect(hook.current.state === 'not-found' && hook.current.message).toBe('Execution zzz was not found.');
	});

	it('refuses an answer that is not a graph instead of drawing nothing', async () => {
		const readGraph = vi.fn().mockResolvedValue({ hello: 'world' });
		const { result: hook } = renderHook(() => useFlowGraph(readGraph, { flowId: 'f' }));
		await waitFor(() => expect(hook.current.state).toBe('error'));
		expect(hook.current.state === 'error' && hook.current.message).toMatch(/not a flow graph/);
	});

	it('says what to do when the view passes no readGraph query', async () => {
		const { result: hook } = renderHook(() => useFlowGraph(undefined, { flowId: 'f' }));
		await waitFor(() => expect(hook.current.state).toBe('error'));
		expect(hook.current.state === 'error' && hook.current.message).toMatch(/declare it under `\$queries`/);
	});

	it('does not refresh a finished run', async () => {
		vi.useFakeTimers({ shouldAdvanceTime: true });
		const readGraph = vi.fn().mockResolvedValue(result('completed'));
		const { result: hook } = renderHook(() => useFlowGraph(readGraph, { executionId: 'e1' }));
		await waitFor(() => expect(hook.current.state).toBe('ready'));
		await act(async () => {
			await vi.advanceTimersByTimeAsync(REFRESH_INTERVAL_MS * 3);
		});
		expect(readGraph).toHaveBeenCalledTimes(1);
	});

	it('refreshes a running execution every 4 seconds until it finishes, then stops', async () => {
		vi.useFakeTimers({ shouldAdvanceTime: true });
		const readGraph = vi
			.fn()
			.mockImplementationOnce(async () => result('running'))
			.mockImplementation(async () => result('completed'));
		const { result: hook } = renderHook(() => useFlowGraph(readGraph, { executionId: 'e1' }));
		await waitFor(() => expect(hook.current.state).toBe('ready'));
		expect(REFRESH_INTERVAL_MS).toBe(4000);
		await act(async () => {
			await vi.advanceTimersByTimeAsync(REFRESH_INTERVAL_MS + 50);
		});
		await waitFor(() => expect(readGraph).toHaveBeenCalledTimes(2));
		await act(async () => {
			await vi.advanceTimersByTimeAsync(REFRESH_INTERVAL_MS * 3);
		});
		expect(readGraph).toHaveBeenCalledTimes(2);
	});

	it('keeps the last graph on screen when a refresh fails, and tries again while the run is live', async () => {
		vi.useFakeTimers({ shouldAdvanceTime: true });
		const readGraph = vi
			.fn()
			.mockImplementationOnce(async () => result('running'))
			.mockImplementation(async () => {
				throw refusal(500, 'disk full');
			});
		const { result: hook } = renderHook(() => useFlowGraph(readGraph, { executionId: 'e1' }));
		await waitFor(() => expect(hook.current.state).toBe('ready'));
		await act(async () => {
			await vi.advanceTimersByTimeAsync(REFRESH_INTERVAL_MS + 50);
		});
		await waitFor(() => expect(readGraph).toHaveBeenCalledTimes(2));
		expect(hook.current.state).toBe('ready');
		expect(hook.current.state === 'ready' && hook.current.refreshError).toBe('disk full');
		await act(async () => {
			await vi.advanceTimersByTimeAsync(REFRESH_INTERVAL_MS + 50);
		});
		await waitFor(() => expect(readGraph).toHaveBeenCalledTimes(3));
	});

	it('does not retry a first read that failed', async () => {
		vi.useFakeTimers({ shouldAdvanceTime: true });
		const readGraph = vi.fn().mockRejectedValue(refusal(500, 'boom'));
		const { result: hook } = renderHook(() => useFlowGraph(readGraph, { executionId: 'e1' }));
		await waitFor(() => expect(hook.current.state).toBe('error'));
		await act(async () => {
			await vi.advanceTimersByTimeAsync(REFRESH_INTERVAL_MS * 3);
		});
		expect(readGraph).toHaveBeenCalledTimes(1);
	});
});
