# CODEMAP

Discovery inventory (rule LAYOUT-3). Paths relative to repo root. Details live in each package README.

## Packages (`packages/`)

| Package | Purpose | Entry |
| --- | --- | --- |
| `flow-cli` | `flow` CLI, daemon, workers, plugin host | `flow-cli/bin/flow.js` (bin `flow`), `flow-cli/src/cli/FlowIndex.ts` |
| `flow-engine` | Pure library: parse and run agent flows | `flow-engine/src/index.ts` |
| `flow-core` | Read-only logic shared by CLI and web side; project id equivalence (`src/project/ProjectIdentity.ts`) | `flow-core/src/index.ts` |
| `flow-sandbox` | Docker Sandboxes (`sbx`) layer | `flow-sandbox/src/SandboxRuntime.ts` |
| `extension-points` | Typed contracts for flow-cli plugins | `extension-points/src/index.ts` |
| `plugin-cli-approval` | `ApprovalProvider`: terminal prompts | `plugin-cli-approval/plugin.config.ts` |
| `plugin-file-approval` | `ApprovalProvider`: request/response files | `plugin-file-approval/plugin.config.ts` |
| `plugin-none` | `WorkspaceProvider`: `process.cwd()` | `plugin-none/plugin.config.ts` |
| `plugin-worktree` | `WorkspaceProvider`: git worktree per task | `plugin-worktree/plugin.config.ts` |
| `app-module-flow` | app-core module: flow state as HTTP routes and DSL pages | `app-module-flow/manifest.json` |
| `app-module-flow-chart` | app-core module: flow graph rendering | `app-module-flow-chart/manifest.json` |
| `orchestrator` | Task queuing, worker dispatch, integrations | `orchestrator/src/index.ts` |
| `worker` | Agent process executing orchestrator tasks | `worker/src/` (folder `flow`) |
| `web-backend` | Fastify HTTP/WebSocket server | `web-backend/src/server.ts` |
| `web-frontend` | React SPA (Vite) | `web-frontend/src/app/App.tsx` |
| `shared-common` | Zero-dependency utilities | `shared-common/src/` |
| `shared-frontend-backend` | HTTP API contract, web-backend <-> web-frontend | `shared-frontend-backend/src/` |
| `shared-orch-worker` | Protocol orchestrator <-> worker | `shared-orch-worker/src/` |
| `test-utils` | Shared test infrastructure | `test-utils/src/` |
| `e2e-web` | Playwright suites for the web app | `e2e-web/playwright.config.integration.ts` |
| `legacy-cli` | LEGACY, pending removal, do not extend (bin `fleet-task`) | `legacy-cli/src/entry-point.ts` |

## Category folders

`flow-sandbox/src` imports across folders as `#<folder>/<Name>` (subpath `imports` in `packages/flow-sandbox/package.json`). Each folder has a README.md, except `plugin/`.

| Folder (`packages/flow-sandbox/src/`) | Holds |
| --- | --- |
| `aws` | AWS profiles, config file, region, Bedrock settings |
| `common` | Error type, logging, bounded text |
| `credentials` | Credential issuing, renewal, placeholders, VM glue |
| `exec` | Exec variant: engine on host, steps via `sbx exec` |
| `harness` | Relay variant: wrapper, inner worker, bridge |
| `leftover` | Sandboxes left by dead wrappers |
| `lifecycle` | Naming, creation, capacity, cleanup, crash handling |
| `network` | Per-sandbox network rules |
| `plugin` | Sandbox plugin tests and `aws-stub.mjs` (no README) |
| `runtime` | sbx-independent parts of the `SandboxRuntime` port, fake |
| `sandbox-image` | Image reference, build plan, plugin bundler |
| `sbx` | sbx CLI adapter (`SbxCliRuntime.ts`), versions |
| `sbx-contract` | Contract checks against sbx, mock fidelity |
| `secret-files` | Owner-only temporary secret files |
| `testing` | Test support, never imported by production code |
| `timing` | Clocks, schedulers, serial queue |
| `workspace` | Host/sandbox path translation, mounts, eligibility |

`packages/extension-points/src`: one folder per extension point, listed in `packages/extension-points/src/README.md`. Only `git/` and `workspace/` have their own README; the others hold a versioned contract (e.g. `approval/v1.ts`).

## Concept -> where

| Concept | Where |
| --- | --- |
| Flow execution, step runner | `packages/flow-engine/src/executor/StepRunner.ts`, `FlowExecutor.ts` |
| Flow scheduling (when, goto, sub-steps) | `packages/flow-engine/src/orchestration/FlowScheduler.ts` |
| Model providers (Claude, Codex) | `packages/flow-engine/src/processing/` |
| Host tools | `packages/flow-engine/src/hosttools/`, `packages/flow-cli/src/worker/HostToolCallService.ts` |
| Workspace rules (engine side) | `packages/flow-engine/src/workspace/` |
| Secrets (analysis / masking) | `packages/flow-engine/src/secrets/`, `packages/flow-cli/src/secrets/` |
| CLI commands | `packages/flow-cli/src/cli/commands/` (`RunCommand.ts`, `WorkerCommand.ts`, `PluginsCommand.ts`) |
| CLI config | `packages/flow-cli/src/config/FlowConfig.ts`, `ConfigLoader.ts` |
| Plugin loading | `packages/flow-cli/src/config/PluginLoader.ts`, `PluginRegistry.ts`, `BuiltinPlugins.ts` |
| Plugin contracts | `packages/extension-points/src/` |
| Worker types and sources | `packages/flow-cli/src/daemon/WorkerTypeCatalog.ts`, `WorkerSourceRegistry.ts` |
| Worker process | `packages/flow-cli/src/worker/Worker.ts` |
| Daemon | `packages/flow-cli/src/daemon/Daemon.ts`, `DaemonRuntime.ts` |
| Step dispatch and routing | `packages/flow-cli/src/daemon/StepDispatcher.ts`, `StepRouter.ts` |
| Workspace providers | `packages/flow-cli/src/workspace/WorkspaceProviders.ts` |
| Flow hooks | `packages/flow-cli/src/daemon/ExecutionHooks.ts`, `loadFlowHooks.ts` |
| Request/result files, inbox/outbox | `packages/flow-cli/src/requests/` (`RequestTransport.ts` is the extension point, `LocalRequestTransport.ts` its default) |
| Distribution to machines, `flow remote` | `packages/flow-cli/src/distribute/` (`DistributeRequestTransport.ts`, `CarrierCli.ts`, `DistributeMain.ts`); docs `docs/flow-distribute.md`, `docs/flow-request-format.md`, `docs/flow-worker-directory.md` |
| Sandbox runtime port | `packages/flow-sandbox/src/SandboxRuntime.ts` |
| Web API | `packages/web-backend/src/routes.ts`, `services/`, `controllers/` |
| Web UI | `packages/web-frontend/src/app/` |
| Orchestrator <-> worker protocol | `packages/shared-orch-worker/src/` |
