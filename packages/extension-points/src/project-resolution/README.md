# project-resolution

Deprecated extension point: resolving the project root of a working directory. No longer consulted; flow uses the shared project registry.

- `v1.ts`: Deprecated `ProjectResolutionProvider.resolve` and `ProjectResolution` (`projectRoot`, `via`); must throw when no root is found.
