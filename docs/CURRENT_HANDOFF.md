# Current handoff

| Field | Current state |
| --- | --- |
| Date | 2026-12-17 |
| Checkout at startup acceptance | OPS-02 startup follow-up on `6797e3c` · Add OPS-02 paper soak and restart coverage |
| Startup incident | The application lock named absent PID 2264. The old API held no database connection. A scratch copy showed no durable operator latch or execution rows. |
| Recovery and regression | Recovered the stale application marker with matching SQLite, WAL and SHM checksums. Verified Windows hot reload, Ctrl+C, repeated starts, durable emergency reset and lock release. |
| Latest automated acceptance | 527 engine and 67 dashboard tests passed. Focused subsets were 54 and 26. Workspace typecheck, production build and Git diff check passed. |
| Public development check | Binance, Bybit and OKX connected after explicit Start. The short development snapshot had 42 registered books and 34 fresh across the venues. |
| 30-minute BTC attempt on `8cdc817` | **FAIL.** The soak stopped after 24m 09.6s measured. A shared feed stall exceeded 60 seconds and freshness was 94.68%. All four planned drills passed and the isolated store closed cleanly. |
| Next gate | Complete a fresh 30-minute BTC run after verifying stable connectivity. The 2-hour and 24-hour stages require separate approval. OPS-02 remains IMPLEMENTED / TESTED. |

[Startup evidence](TESTING_AND_ACCEPTANCE.md#ops-02-development-startup-evidence) · [Operator recovery](../README.md#recover-a-stale-local-writer-lock) · [Operational safety](SAFETY_INVARIANTS.md#writer-ownership)

The soak used isolated loopback port 31867 and a separate dashboard on 31868. The isolated SQLite store, writer lock, and listener were released. The existing application database, WAL, SHM, and writer marker matched their pre-attempt hashes. At preflight the normal API was offline and its marker's PID was absent. Review the owning process through the separate [local recovery procedure](../README.md#recover-a-stale-local-writer-lock) before starting the normal API.

## Next operator session

Review the failed attempt and Windows connectivity events, then confirm stable public access to Binance, Bybit, and OKX before a fresh 30-minute BTC run. Use a new output path and an isolated loopback port if the normal development API is in use. The retry requires the full measured window, all four planned drills and every acceptance gate. The harness now includes terminal outages in its reported maximum.

[30-minute attempt evidence](TESTING_AND_ACCEPTANCE.md#ops-02-30-minute-btc-attempt) [Operator runbook and exact command](OPS_02_PUBLIC_SOAK.md#30-minute-stage)

## Operational decisions and limits

- Use only isolated paper stores. The USD 50 hard maximum and lower protected startup ceilings apply.
- An emergency latch or interrupted armed run requires safe in-process reconciliation where applicable, reset, then a separate Start. Recovering an interrupted cycle keeps its venue holds until durable settlement. A failed latch write retains restart protection when a prior file-backed armed marker exists.
- Preserve unrelated workspace changes and audit files. Credentials, exchange account access, live execution, and money movement require separate authorization. Commit or push only with explicit authorization.
