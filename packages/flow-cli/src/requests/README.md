# requests

Request and result documents, the worker loop and the worker directory. Formats: `docs/flow-request-format.md`, `docs/flow-worker-directory.md`.

## Extension point `request-transport`

`RequestTransport.ts` defines it: inbox, result outbox, peer online state, registration broadcast, and the fix texts of the request loop. Core code depends on these interfaces only.

| `requests.transport` | Extension |
| --- | --- |
| `local` (default) | `LocalRequestTransport.ts`: this machine only, starts no process |
| `distribute` | `../distribute/` |

`RequestTransportFactory.ts` registers both as built-ins in the plugin host and builds the configured one; it keeps no registry of its own.
