# Current handoff

| Field | Current state |
| --- | --- |
| Date | 2026-12-19 |
| Checkout at startup acceptance | OPS-02 startup follow-up on `6797e3c` · Add OPS-02 paper soak and restart coverage |
| Startup incident | The application lock named absent PID 2264. The old API held no database connection. A scratch copy showed no durable operator latch or execution rows. |
| Recovery and regression | Recovered the stale application marker with matching SQLite, WAL and SHM checksums. Verified Windows hot reload, Ctrl+C, repeated starts, durable emergency reset and lock release. |
| Latest automated acceptance | 527 engine and 67 dashboard tests passed. Focused subsets were 54 and 26. Workspace typecheck, production build and Git diff check passed. |
| Public development check | Binance, Bybit and OKX connected after explicit Start. The short development snapshot had 42 registered books and 34 fresh across the venues. |
| 30-minute BTC attempt on `8cdc817` | **FAIL.** The soak stopped after 24m 09.6s measured. A shared feed stall exceeded 60 seconds and freshness was 94.68%. All four planned drills passed and the isolated store closed cleanly. |
| 30-minute BTC repeat on `f950b02` | **FAIL during startup.** Binance port 9443 reset and never synchronized inside 60 s. Bybit and OKX synchronized, but the measured window remained at 0 s. The isolated writer and sockets closed cleanly. |
| Binance connectivity follow-up | Direct probes reached TCP and intermittently stalled at TLS on both `stream.binance.com` ports. The Binance adapter now ends a stalled handshake after 20 s. The post-fix preflight recovered on the third attempt in 47.532 s and passed 19/19 polls over 20.007 s. |
| Next gate | Verify repeatable Binance startup on the operator's network before a newly authorized 30-minute attempt. The 2-hour and 24-hour stages require separate approval. OPS-02 remains IMPLEMENTED / TESTED. |

[Startup evidence](TESTING_AND_ACCEPTANCE.md#ops-02-development-startup-evidence) · [Operator recovery](../README.md#recover-a-stale-local-writer-lock) · [Operational safety](SAFETY_INVARIANTS.md#writer-ownership)

Both 30-minute attempts used an isolated loopback API and a temporary SQLite store. The repeat released the API listener, sockets and writer lock. The application database and sidecars matched their preflight hashes. The preflight found no competing API or active writer.

## Next operator session

On the intended network, run the linked short three-venue preflight from fresh processes. If TLS stalls recur, compare with an operator-approved connection and give the network operator the recorded UTC timestamps and IPs for outbound TLS to `stream.binance.com:9443`. Continue to the 30-minute stage after repeatable preflight startup and fresh operator approval. Use the existing thresholds and four drills.

[Short preflight command](OPS_02_PUBLIC_SOAK.md#short-connectivity-preflight) [Connectivity evidence](TESTING_AND_ACCEPTANCE.md#ops-02-binance-connectivity-diagnostic) [30-minute operator command](OPS_02_PUBLIC_SOAK.md#30-minute-stage)

## Operational decisions and limits

- Use only isolated paper stores. The USD 50 hard maximum and lower protected startup ceilings apply.
- An emergency latch or interrupted armed run requires safe in-process reconciliation where applicable, reset, then a separate Start. Recovering an interrupted cycle keeps its venue holds until durable settlement. A failed latch write retains restart protection when a prior file-backed armed marker exists.
- Preserve unrelated workspace changes and audit files. Credentials, exchange account access, live execution, and money movement require separate authorization. Commit or push only with explicit authorization.
