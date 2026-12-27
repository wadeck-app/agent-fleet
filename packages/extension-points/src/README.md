# src

Contracts between flow and its plugins, one folder per extension point, plus the manifest, the shared git hardening and workspace path rules.

- `approval/`: Extension point: how a worker asks the user for input, a choice or an approval.
- `authentication/`: Extension point: decides whether a peer presenting a credential may join the daemon.
- `git/`: Hardened git: the argument and environment builder that neutralises repository-written config, and the filter-driver listing.
- `interactivity-policy/`: Extension point S9: what happens to a step that needs a human when no connected worker can host one.
- `project-resolution/`: Deprecated extension point: resolving the project of a working directory (flow uses the shared project registry now).
- `provisioning/`: Extension point S8: whether to wait for, create, or ignore capacity for demand no live worker serves.
- `step-distribution/`: Extension point S3: ordering of the workers already allowed to run a step (never drops candidates).
- `worker-acceptance/`: Extension point S4: whether a given worker is allowed to run a given step.
- `worker-source/`: Extension point: what a worker needs to join a daemon and how a plugin starts one.
- `worker-type/`: Extension point: a kind of worker supplied by a plugin, with run-end notification and disposal.
- `workspace/`: Workspace provider contract (v1), the base directory validation and the dual-error release helper.
- `extension-points.test.ts`: Tests only: extension-points interfaces compile correctly.
- `index.ts`: Convenience re-export of latest extension point interfaces per spec.
- `manifest.ts`: types of a plugin manifest (`PluginManifest`, `PluginImplementation`).
- `sensitiveFields.ts`: `SENSITIVE_FIELDS`, the option names whose literal values are refused.
