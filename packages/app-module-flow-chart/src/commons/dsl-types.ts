// Response types of the `$type: http` sources of the dsl-views (`response: <TypeName>`, read by `app-core-cli check`).
// Only re-exports: each type is declared by the backend route that builds the answer, so view and route share one type.
export type { FlowIndexResponse } from '../backend/GraphRoutes.js';
