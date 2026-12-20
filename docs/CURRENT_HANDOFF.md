# Current handoff

**Business decision pending.** The next proposed engineering task is a bounded offline paper replay for one USDT market on two core venues, with a separate low-resource baseline. The scanner estimates net edge on request. The caller-driven paper executor and durable safety checks have source and test evidence. Profitability, peak-hour opportunity rates and limited-host readiness require new evidence. [Proposed tracks and decision criteria](DEVELOPMENT_ROADMAP.md#proposed-independent-development-tracks)

| Field | Current state |
| --- | --- |
| Date | 2026-12-20 |
| Planning review baseline | Clean `d24c9f1` at review start. Inspected scanner, fee, API, runtime, capital and execution paths, relevant regression coverage and the saved 30-minute receipts. |
| Checkout at startup acceptance | OPS-02 startup follow-up on `6797e3c` · Add OPS-02 paper soak and restart coverage |
| Startup incident | The application lock named absent PID 2264. The old API held no database connection. A scratch copy showed no durable operator latch or execution rows. |
| Recovery and regression | Recovered the stale application marker with matching SQLite, WAL and SHM checksums. Verified Windows hot reload, Ctrl+C, repeated starts, durable emergency reset and lock release. |
| Last recorded full suites | 542 engine and 69 dashboard tests passed on the MKT-02 worktree based on `34401c0`. Workspace typecheck, production build and Git diff check passed at that checkpoint. |
| Public development check | Binance, Bybit and OKX connected after explicit Start. The short development snapshot had 42 registered books and 34 fresh across the venues. |
| 30-minute BTC attempt on `8cdc817` | **FAIL.** The soak stopped after 24m 09.6s measured. A shared feed stall exceeded 60 seconds and freshness was 94.68%. All four planned drills passed and the isolated store closed cleanly. |
| 30-minute BTC repeat on `f950b02` | **FAIL during startup.** Binance port 9443 reset and never synchronized inside 60 s. Bybit and OKX synchronized, but the measured window remained at 0 s. The isolated writer and sockets closed cleanly. |
| Binance connectivity follow-up | Direct probes reached TCP and intermittently stalled at TLS on both `stream.binance.com` ports. The Binance adapter now ends a stalled handshake after 20 s. The post-fix preflight recovered on the third attempt in 47.532 s and passed 19/19 polls over 20.007 s. |
| Repeatability gate | **PASS, 3/3** on the Binance market-data-only route on clean `7f26a97`. All three short runs had 100% fresh regular polls and clean teardown. The previous route passed two of three. |
| 30-minute BTC on `7f26a97` | **FAIL, RSS.** Completed 1,800.002 s at 99.81% fresh polls with all four drills and clean teardown. Median RSS grew 116.25 MiB against 64 MiB. Heap grew 1.50 MiB. [Saved evidence and analysis](TESTING_AND_ACCEPTANCE.md#ops-02-rss-failure-and-follow-up) |
| 30-minute BTC on `8893517` | **FAIL, RSS.** Completed 1,800.005 s at 99.88% freshness with four drills and clean teardown. Median RSS grew 73.68 MiB against 64 MiB. Physical V8 heap capacity grew 117.50 MiB while live post-GC heap grew 2.69 MiB. [Repeat and profile](TESTING_AND_ACCEPTANCE.md#ops-02-rss-repeat-and-v8-allocation-profile) |
| RSS follow-up | Reduced Binance catalogue parsing and Decimal sort copies. The measured worker now polls its isolated API using real loopback HTTP. The fixture scanner output matched and the eight-request loopback benchmark retained 54.09 MiB V8 capacity after GC versus 158.09 MiB with injection. Ninety-six focused tests passed. |
| 30-minute BTC on `fce4177` | **Runner PASS. Operator acceptance PENDING.** Measured 1,800.005 s at 99.88% freshness, passed all four drills and tore down cleanly. RSS grew 44.68 MiB against 64 MiB. Post-GC heap grew 2.61 MiB against 32 MiB. The review found direct API assertions and no same-run dashboard or paired API captures. [Acceptance review](TESTING_AND_ACCEPTANCE.md#ops-02-btc30-runner-pass-and-acceptance-review) |
| 30-minute BTC on `956ed9e` | **FAIL, RSS. Dashboard PASS, 10/10.** Run `6b3aa8b3-ad6d-497a-9668-7e63a0fd6e83` measured 1,800.001 s at 99.94% freshness with four drills and clean teardown. RSS grew 74.78 MiB against 64 MiB. Post-GC live heap grew 3.82 MiB and physical V8 heap grew 102.45 MiB. [Run comparison](TESTING_AND_ACCEPTANCE.md#ops-02-observer-rss-follow-up) |
| Observer RSS follow-up | The read-only Vite proxy now reuses up to eight upstream loopback connections. The bounded replay preserved request and scan counts and reduced engine socket opens from 466 to six. All ten dashboard captures and the detached 20-second short preset passed offline with clean teardown. [Profile and verification](TESTING_AND_ACCEPTANCE.md#ops-02-observer-rss-follow-up) |
| Windows background workflow | Verified detached PID monitoring, duplicate prevention, automatic failure reporting at the startup deadline, cooperative cancellation, and clean teardown. The operator runbook now covers all three durations and a dedicated dashboard proxy for each worker. |
| MKT-01 | IMPLEMENTED / TESTED. Public market rules refresh after 60 seconds and expire per venue after five minutes. Invalid or withdrawn rules block affected pairs before reservation. Explicit Start enrolls feed identities. |
| MKT-02 | IMPLEMENTED / TESTED for Gate.io public spot. Set `ARBIX_ENABLE_GATE_PUBLIC_SPOT=1` before starting the API, then use Start to enroll Gate.io markets for diagnostics. [Acceptance evidence](TESTING_AND_ACCEPTANCE.md#mkt-02-gateio-public-spot-acceptance) |
| Next gate | OPS-02 remains IMPLEMENTED / TESTED with extended acceptance pending. Require a single approved `btc30` pass with both measured and dashboard evidence before `btceth2h`, followed by `btcethsol24h` after the 2-hour stage passes. |
| Next engineering task | Specify the versioned offline replay and its first decision report. Resource baselining can proceed independently with a fixed fixture. Formal MKT-03, OPS-03 and OPS-04 remain gated on OPS-02. [Roadmap](DEVELOPMENT_ROADMAP.md#future-development) |

[Startup evidence](TESTING_AND_ACCEPTANCE.md#ops-02-development-startup-evidence) · [Operator recovery](../README.md#recover-a-stale-local-writer-lock) · [Operational safety](SAFETY_INVARIANTS.md#writer-ownership)

The 30-minute attempts used isolated loopback APIs and temporary SQLite stores. The startup-failure repeat confirmed release of the API listener, sockets and writer lock and recorded matching preflight hashes for the application database and sidecars. The RSS-failure run reported verified teardown and empty scratch.

## Proposed next work

1. **Paper economics first.** Size BTC/USDT on two eligible core venues using both legs' rules, local USDT/base inventory and fee-inclusive holds. The USD 50 hard cap allows at most USD 25 of fee-inclusive reservation per leg with two USD 25 allocations and full headroom. Test smaller sizes against actual increments and minimums. Use isolated SQLite and the existing guarded executor, with versioned public depth for the economics and synthetic fixtures for failure coverage.
2. **Measure opportunity frequency and net P&L.** Use preselected peak and off-peak UTC windows across weekdays and weekends. Report distinct eligible episodes and settled cycles per scheduled hour, liquid capacity, time unavailable, reasons for rejection and inventory depletion. Validate held-out periods with taker fees, VWAP, delayed fills, partials and recovery, then compare conservative paper P&L with the measured hosting cost. The public OPS-02 runner uses an empty wallet and measures operations. [Proposed research and decision criteria](DEVELOPMENT_ROADMAP.md#shortest-proposed-path-to-a-profitability-decision)
3. **Baseline a small host in parallel.** Start with the proposed 1 vCPU and 512 MiB profile, one engine process and a single SQLite writer. Measure memory, CPU, scan latency, coverage, disk and egress with a representative offline workload. Production readiness requires accepted OPS-02 evidence and approved paper deployment, including supervised fail-closed restart, restricted operator access, backup/restore and rollback drills. [Production readiness](DEVELOPMENT_ROADMAP.md#production-readiness-for-a-paper-only-service)

## Next authorized OPS-02 operator session

Run `Invoke-Ops02 start short` and review its complete report. Use the three-preflight sequence if the connection changes or the short check fails. Start `Invoke-Ops02 start btc30` after approval. Review the ten browser captures, paired API responses, all resource telemetry and clean teardown for that run. Retain both earlier BTC receipts. The 2-hour stage follows operator acceptance of a fully evidenced 30-minute pass.

[Latest review](TESTING_AND_ACCEPTANCE.md#ops-02-observer-rss-follow-up) [Operator commands](OPS_02_PUBLIC_SOAK.md#rss-follow-up)

## Operational decisions and limits

- Use only isolated paper stores. The USD 50 hard maximum and lower protected startup ceilings apply.
- An emergency latch or interrupted armed run requires safe in-process reconciliation where applicable, reset, then a separate Start. Recovering an interrupted cycle keeps its venue holds until durable settlement. A failed latch write retains restart protection when a prior file-backed armed marker exists.
- Preserve unrelated workspace changes and audit files. Credentials, exchange account access, live execution, and money movement require separate authorization. Commit or push only with explicit authorization.

The 2026-12-20 planning pass used read-only `rg`, `Get-Content`, saved JSON receipts and Git inspection at `d24c9f1`. Verification for the documentation changes used `git diff --check` and checks of the changed paths and new links. Application tests, builds, live feed probes, soak runs and host benchmarks were outside this planning pass.
