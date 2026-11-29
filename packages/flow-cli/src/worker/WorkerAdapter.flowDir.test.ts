import type { AssignableStep, ExecutionContext } from '../ipc/Protocol';
import type { SendMessageFn, StepRunnerFactory } from './WorkerAdapter';
import { WorkerAdapter } from './WorkerAdapter';

const step = { id: 'call', name: 'Call', type: 'script', script: 'echo x' } as unknown as AssignableStep;

function context(flowDir: string | undefined): ExecutionContext {
	return {
		executionId: 'testexec',
		inputs: {},
		stepOutputs: {},
		stepMeta: {},
		workspaceDir: '/tmp/ws',
		outputsDir: '/tmp/ws.meta/outputs',
		cwd: '/tmp/ws',
		...(flowDir === undefined ? {} : { flowDir }),
	};
}

describe('WorkerAdapter context.flowDir', () => {
	let executeStep: ReturnType<typeof vi.fn>;
	let adapter: WorkerAdapter;
	const sendMessage: SendMessageFn = () => undefined;

	beforeEach(() => {
		executeStep = vi.fn().mockResolvedValue({ outputs: {} });
		const factory: StepRunnerFactory = () => ({ executeStep }) as never;
		adapter = new WorkerAdapter(factory);
	});

	it('exposes the directory sent by the daemon as context.flowDir of the template context', async () => {
		await adapter.execute(step, context('/registry/projects/ab12cd34/flow/config'), sendMessage);
		const templateContext = executeStep.mock.calls[0]![2] as { context: Record<string, string> };
		expect(templateContext.context['flowDir']).toBe('/registry/projects/ab12cd34/flow/config');
	});

	it('leaves it absent (so the renderer fails loudly) when the daemon sent none', async () => {
		await adapter.execute(step, context(undefined), sendMessage);
		const templateContext = executeStep.mock.calls[0]![2] as { context: Record<string, string> };
		expect('flowDir' in templateContext.context).toBe(false);
	});
});
