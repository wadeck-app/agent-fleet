# distribute

The `distribute` extension of the `request-transport` point (`../requests/README.md`), plus the `flow distribute` and `flow remote` commands. User documentation: `docs/flow-distribute.md`.

| Files | Role |
| --- | --- |
| `CarrierCli.ts` | Only place holding the carrier's program name, command words and environment variables |
| `DistributeRequestTransport.ts`, `RegisterDistributeTransport.ts` | The plugin and its registration as built-in `plugins.distribute.default` |
| `DistributeRequestInbox.ts`, `DistributeResultOutbox.ts`, `DistributePeerOnlineState.ts`, `DistributeRegistrationBroadcast.ts` | The four parts of the transport |
| `Distribute{Main,Command,Commands,Applier,Alias,AllowSet,Refusal,LogContextReader}.ts` | `flow distribute` |
| `Remote*.ts` | `flow remote`; fails with the fix unless `requests.transport` is `distribute` |

Guard tests: `CarrierOnlyInDistribute.test.ts` (no code outside this folder imports the adapter or names the program), `LogContextOnlyInDistribute.test.ts`.
