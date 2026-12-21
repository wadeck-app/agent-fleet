import type { ModuleContext } from '@wadeck-app/app-core-sdk';
import type { FlowQueryService } from 'flow-core';

import { replyWithError } from './ErrorReply.js';
import { type NoticeFields, replyNotFoundOrError } from './NotFoundNotice.js';
import type { Row } from './ResponseTypeHelpers.js';

/** `GET /plugins`. */
export interface PluginListResponse {
	plugins: Row<ReturnType<FlowQueryService['listPlugins']>[number]>[];
}

/** `GET /plugins/:id`: the plugin, or the not-found notice. */
export type PluginDetailResponse = Partial<ReturnType<FlowQueryService['describePlugin']>> &
	NoticeFields & {
		found: boolean;
		optionRows?: { name: string; description: string }[];
	};

/** `GET /plugins` and `GET /plugins/:id` (`flow plugins list` / `flow plugins show`). The detail also carries `optionRows`: the same options as `{ name, description }` rows, since a DSL table renders arrays, not objects. */
export function registerPluginRoutes(ctx: ModuleContext, service: FlowQueryService): void {
	ctx.registerRoute('GET', '/plugins', (_req, reply) => {
		try {
			const plugins = service.listPlugins();
			const body: PluginListResponse = { plugins };
			return reply.code(200).send(body);
		} catch (err) {
			return replyWithError(reply, err);
		}
	});

	ctx.registerRoute('GET', '/plugins/:id', (req, reply) => {
		const { id } = req.params as { id: string };
		try {
			const description = service.describePlugin(id);
			const optionRows = Object.entries(description.options).map(([name, optionDescription]) => ({
				name,
				description: optionDescription,
			}));
			const body: PluginDetailResponse = { ...description, optionRows, found: true };
			return reply.code(200).send(body);
		} catch (err) {
			return replyNotFoundOrError(reply, err, id);
		}
	});
}
