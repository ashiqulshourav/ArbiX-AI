# Current handoff

| Field | Current state |
| --- | --- |
| Date | 2026-12-19 |
| Checkout at startup acceptance | OPS-02 startup follow-up on `6797e3c` · Add OPS-02 paper soak and restart coverage |
| Startup incident | The application lock named absent PID 2264. The old API held no database connection. A scratch copy showed no durable operator latch or execution rows. |
| Recovery and regression | Recovered the stale application marker with matching SQLite, WAL and SHM checksums. Verified Windows hot reload, Ctrl+C, repeated starts, durable emergency reset and lock release. |
| Latest automated acceptance | 542 engine and 69 dashboard tests passed on the MKT-02 worktree based on `34401c0`. Workspace typecheck, production build and Git diff check passed. |
| Public development check | Binance, Bybit and OKX connected after explicit Start. The short development snapshot had 42 registered books and 34 fresh across the venues. |
| 30-minute BTC attempt on `8cdc817` | **FAIL.** The soak stopped after 24m 09.6s measured. A shared feed stall exceeded 60 seconds and freshness was 94.68%. All four planned drills passed and the isolated store closed cleanly. |
| 30-minute BTC repeat on `f950b02` | **FAIL during startup.** Binance port 9443 reset and never synchronized inside 60 s. Bybit and OKX synchronized, but the measured window remained at 0 s. The isolated writer and sockets closed cleanly. |
| Binance connectivity follow-up | Direct probes reached TCP and intermittently stalled at TLS on both `stream.binance.com` ports. The Binance adapter now ends a stalled handshake after 20 s. The post-fix preflight recovered on the third attempt in 47.532 s and passed 19/19 polls over 20.007 s. |
| Repeatability gate | **FAIL, 2/3.** The third preflight exceeded the 60-second feed recovery budget after two Binance handshake deadlines. Bybit and OKX synchronized. Cleanup passed and the 30-minute stage did not launch. |
| Windows background workflow | Verified detached PID monitoring, duplicate prevention, automatic failure reporting at the startup deadline, cooperative cancellation, and clean teardown. The operator runbook now covers all three durations and a dedicated dashboard proxy for each worker. |
| MKT-01 | IMPLEMENTED / TESTED. Public market rules refresh after 60 seconds and expire per venue after five minutes. Invalid or withdrawn rules block affected pairs before reservation. Explicit Start enrolls feed identities. |
| MKT-02 | IMPLEMENTED / TESTED for Gate.io public spot. Set `ARBIX_ENABLE_GATE_PUBLIC_SPOT=1` before starting the API, then use Start to enroll Gate.io markets for diagnostics. [Acceptance evidence](TESTING_AND_ACCEPTANCE.md#mkt-02-gateio-public-spot-acceptance) |
| Next gate | On the intended network, pass three consecutive 20-second preflights using the Binance market-data-only route. Then accept 30 minutes BTC, 2 hours BTC/ETH and 24 hours BTC/ETH/SOL in order. OPS-02 remains IMPLEMENTED / TESTED. |
| Next engineering task | MKT-03 awaits OPS-02 extended soak acceptance. Additional exchange adapters require a separately agreed scope. [Roadmap](DEVELOPMENT_ROADMAP.md#future-development) |

[Startup evidence](TESTING_AND_ACCEPTANCE.md#ops-02-development-startup-evidence) · [Operator recovery](../README.md#recover-a-stale-local-writer-lock) · [Operational safety](SAFETY_INVARIANTS.md#writer-ownership)

Both 30-minute attempts used an isolated loopback API and a temporary SQLite store. The repeat released the API listener, sockets and writer lock. The application database and sidecars matched their preflight hashes. The preflight found no competing API or active writer.

## Next operator session

Run the three fresh-process checks on the intended connection. The background presets use `data-stream.binance.vision:443`, which delivered advancing depth in the saved Binance diagnostic. Repeatability and duration on the operator's network remain open. If a preflight stalls, share its UTC timestamps and destination with the network operator. After three passes, launch the 30-minute preset when approved and capture matched dashboard and API evidence. Review the report before approving each longer stage. The first attempt also recorded a shared three-venue stall, so Binance startup alone cannot establish sustained feed stability.

[Short preflight command](OPS_02_PUBLIC_SOAK.md#short-connectivity-preflight) [Repeatability and background evidence](TESTING_AND_ACCEPTANCE.md#ops-02-repeatability-and-windows-background-workflow) [Unattended Windows commands](OPS_02_PUBLIC_SOAK.md#unattended-windows-run) [MKT-01 acceptance](TESTING_AND_ACCEPTANCE.md#mkt-01-market-rule-refresh-acceptance)

## Operational decisions and limits

- Use only isolated paper stores. The USD 50 hard maximum and lower protected startup ceilings apply.
- An emergency latch or interrupted armed run requires safe in-process reconciliation where applicable, reset, then a separate Start. Recovering an interrupted cycle keeps its venue holds until durable settlement. A failed latch write retains restart protection when a prior file-backed armed marker exists.
- Preserve unrelated workspace changes and audit files. Credentials, exchange account access, live execution, and money movement require separate authorization. Commit or push only with explicit authorization.
