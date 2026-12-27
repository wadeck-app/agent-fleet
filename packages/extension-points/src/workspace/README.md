# workspace

Workspace provider contract (v1), the base directory validation and the dual-error release helper.

- `pathValidation.ts`: daemon serves many projects, so its own cwd says nothing about the run.
- `releaseWorkspace.ts`: Implements the release() dual-error contract from the workspace-provider spec: - No prior error: propagate the release error as the run error.
- `v1.ts`: the `WorkspaceProvider` contract (allocate, release, adopt) and its request/handle types.
