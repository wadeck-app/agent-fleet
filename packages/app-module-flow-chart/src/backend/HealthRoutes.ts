import type { ModuleContext } from '@wadeck-app/app-core-sdk';
import { FlowDefinitionError, type FlowQueryService, errorMessage } from 'flow-core';

export interface HealthCheck {
	name: string;
	ok: boolean;
	detail?: string;
}

type CheckOutcome = Omit<HealthCheck, 'name'>;

/** Runs one check: a throw is a failed check carrying the error text, never a 5xx. */
function runCheck(name: string, check: () => CheckOutcome): HealthCheck {
	try {
		return { name, ...check() };
	} catch (err) {
		return { name, ok: false, detail: errorMessage(err) };
	}
}

/**
 * `GET /health` (app-core-cli update test, not a page source): read-only checks of what the pages rely on, the flow
 * definitions the index lists and the graph of the first one that still has a file (the code path of `GET /graph`).
 * No flow known, or none with a file left, is ok.
 * Both checks are synchronous reads of local files, so there is no timeout to apply.
 */
export function registerHealthRoutes(ctx: ModuleContext, service: FlowQueryService): void {
	ctx.registerRoute('GET', '/health', (_req, reply) => {
		let flowIds: string[] = [];
		const definitions = runCheck('flow-definitions', () => {
			try {
				flowIds = service.listFlows().map(flow => flow.flowId);
			} catch (err) {
				return {
					ok: false,
					detail: `Cannot read the flows in ${service.directories.executionsDir}: ${errorMessage(err)}`,
				};
			}
			return flowIds.length === 0 ? { ok: true, detail: 'no flow known' } : { ok: true };
		});
		const graph = runCheck('flow-graph', () => {
			if (flowIds.length === 0) {
				return { ok: true, detail: 'no flow known' };
			}
			// A flow whose file was deleted (a one-off run of a temp file) is data, not a fault of this module: it must
			// not keep the module unhealthy and block every app-core update. The first flow that still has a file is checked.
			for (const flowId of flowIds) {
				try {
					service.getFlowGraph({ flowId });
					return { ok: true };
				} catch (err) {
					if (err instanceof FlowDefinitionError && err.kind === 'flow-file-missing') {
						continue;
					}
					return { ok: false, detail: `The graph of flow ${flowId} does not build: ${errorMessage(err)}` };
				}
			}
			return {
				ok: true,
				detail: `${flowIds.length} flow(s) known, none has its file left (deleted since the last run): no graph to build`,
			};
		});
		const checks = [definitions, graph];
		return reply.code(200).send({ ok: checks.every(check => check.ok), checks });
	});
}
