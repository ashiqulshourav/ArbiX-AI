# Current handoff

**On-demand Windows launch is ready.** Run `.\scripts\Start-Arbix.ps1` and open `http://127.0.0.1:5173`. Healthy startup displays STOPPED. Start from the dashboard when needed. Stop and review exposure, then press Enter in the launcher terminal to close the API and SQLite. Wait for the confirmed close message before shutting down Windows. [Operator workflow and recovery](../README.md#on-demand-local-operation-on-windows)

| Field | Current state |
| --- | --- |
| Date | 2026-12-20 |
| Planning review baseline | Clean `d24c9f1` at review start. Inspected scanner, fee, API, runtime, capital and execution paths, relevant regression coverage and the saved 30-minute receipts. |
| Lightweight implementation evidence | Worktree based on `6bc11d2`. 53 focused engine tests, 45 focused dashboard tests, both package typechecks and the one-frame CLI check passed. The Order Books route used three reads versus eight in the full profile. CPU and hosting fit remain unmeasured. |
| Bounded BTC profitability evidence | Worktree based on `3814af5`. Corrected Binance market notional flags and Bybit spot quantity increments after the first capture failed metadata eligibility. The second capture had 27.460/30.000 s fresh paired depth. The offline screen reproduced all counts. A synthetic delayed candidate separately exercised guarded SQLite settlement. 58 focused serial tests and engine typecheck passed. [Commands and receipts](TESTING_AND_ACCEPTANCE.md#bounded-btcusdt-paper-validation) |
| PROF-02 verification | Worktree based on `10bbfb8`. 53 focused serial tests and engine typecheck passed. Fixture coverage includes preselection, exclusion of concurrent captures, legal grids, one guarded fill across sizes, carried inventory and hash-checked reports. Real multi-window profitability and resource use await the operator study. [Verification](TESTING_AND_ACCEPTANCE.md#prof-02-multi-window-research) |
| On-demand Windows verification | Worktree based on `95f544c`. The combined bundle and loopback API opened STOPPED, accepted explicit fixture Start, refused duplicate launch and closed SQLite cleanly. A forced fixture exit preserved the stale writer marker and armed state until explicit recovery. 75 distinct focused engine and 30 dashboard cases passed serially. [Verification](TESTING_AND_ACCEPTANCE.md#on-demand-windows-local-operation) |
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
| Next operator task | Use the on-demand launcher for local paper sessions. Close it before a separate PROF-02 capture, which uses the same checkout lock. The first four-window public study, MKT-03, OPS-03 and OPS-04 retain their existing evidence and acceptance dependencies. [Local commands](../README.md#on-demand-local-operation-on-windows) · [Research commands](../README.md#prof-02-multi-window-btcusdt-research) |

[Startup evidence](TESTING_AND_ACCEPTANCE.md#ops-02-development-startup-evidence) · [Operator recovery](../README.md#recover-a-stale-local-writer-lock) · [Operational safety](SAFETY_INVARIANTS.md#writer-ownership)

The 30-minute attempts used isolated loopback APIs and temporary SQLite stores. The startup-failure repeat confirmed release of the API listener, sockets and writer lock and recorded matching preflight hashes for the application database and sidecars. The RSS-failure run reported verified teardown and empty scratch.

## Proposed next work

1. **Run the preselected BTC/USDT study.** Use the Asia, Europe, US and quiet slots starting at 02:00, 08:00, 14:00 and 22:00 UTC, with each capture fully inside its five-minute slot. Keep the study directory and its paper ledger together. [Exact commands](../README.md#prof-02-multi-window-btcusdt-research)
2. **Review observed profitability before extending the study.** Compare hourly distinct opportunities, depth, fees, funding and delay rejections, and reconcile any guarded fills with the receipt. Compare held-out results with actual operating costs once there is meaningful filled evidence. [Decision criteria](DEVELOPMENT_ROADMAP.md#shortest-proposed-path-to-a-profitability-decision)
3. **Keep the no-spend hosting target.** Use `ARBIX_MARKET_SYMBOLS=BTC` and optionally `VITE_LIGHTWEIGHT_POLLING=1` for local work. Namecheap Stellar Plus restricts unattached daemons. Keep the persistent engine local and consider only approved static assets or sanitized reports for the existing account. A low-resource benchmark and engine deployment approval remain pending. [Hosting boundary](DEVELOPMENT_ROADMAP.md#production-readiness-for-a-paper-only-service)

## Next authorized OPS-02 operator session

Run `Invoke-Ops02 start short` and review its complete report. Use the three-preflight sequence if the connection changes or the short check fails. Start `Invoke-Ops02 start btc30` after approval. Review the ten browser captures, paired API responses, all resource telemetry and clean teardown for that run. Retain both earlier BTC receipts. The 2-hour stage follows operator acceptance of a fully evidenced 30-minute pass.

[Latest review](TESTING_AND_ACCEPTANCE.md#ops-02-observer-rss-follow-up) [Operator commands](OPS_02_PUBLIC_SOAK.md#rss-follow-up)

## Operational decisions and limits

- Use only isolated paper stores. The USD 50 hard maximum and lower protected startup ceilings apply.
- An emergency latch or interrupted armed run requires safe in-process reconciliation where applicable, reset, then a separate Start. Recovering an interrupted cycle keeps its venue holds until durable settlement. A failed latch write retains restart protection when a prior file-backed armed marker exists.
- Preserve unrelated workspace changes and audit files. Credentials, exchange account access, live execution, and money movement require separate authorization. Commit or push only with explicit authorization.

Keep verification lightweight on the operator PC. This batch used serial single-worker regressions and short loopback checks with offline market fixtures. Public feeds, full suites, soaks, stress runs and profiling were outside this batch. [Commands and results](TESTING_AND_ACCEPTANCE.md#on-demand-windows-local-operation)
