# provisioning

Extension point S8: decides whether to wait for or locally create workers when queued demand has no worker.

- `v1.ts`: `ProvisioningProvider.decide` (synchronous, asked on every dispatch pass) taking a `ProvisioningRequest` (unmet demand, waiting time, declared sources, allowance) and returning `fork` count plus optional `warning`.
