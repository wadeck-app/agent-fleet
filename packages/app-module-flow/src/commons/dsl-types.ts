// Response types of the `$type: http` sources of the dsl-views (`response: <TypeName>`, read by `app-core-cli check`).
// Only re-exports: each type is declared by the backend route that builds the answer, so view and route share one type.
// A page of one record has two answers on the same route: the record, or the not-found notice (NotFoundNotice.ts,
// HTTP 200, `found: false`). Those types are flat: every field of both answers, optional, plus `found`.
export type { ExecutionDetailResponse, ExecutionListResponse, FlowListResponse } from '../backend/ExecutionRoutes.js';
export type { ExecutionLogsResponse } from '../backend/ExecutionLogRoutes.js';
export type { RunDigest } from '../backend/ExecutionWidgetRoutes.js';
export type { DaemonLogResponse } from '../backend/LogRoutes.js';
export type { PluginDetailResponse, PluginListResponse } from '../backend/PluginRoutes.js';
export type { SlotNodes } from '../backend/SlotNodes.js';
export type { RecentWorkerListResponse, WorkerListResponse, WorkerLogResponse } from '../backend/WorkerRoutes.js';
