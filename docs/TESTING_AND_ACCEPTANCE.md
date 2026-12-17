# Testing and acceptance

## Last recorded verification

The OPS-02 development startup follow-up ran on Windows with Node 24.11.0 and pnpm 12.28.0 on the worktree based on `6797e3c`. Automated checks used temporary or in-memory databases. The recovered application store was opened only for normal development operation.

| Command | Follow-up result |
| --- | --- |
| `pnpm --filter @arbix/market-engine exec vitest run src/persistence/database.test.ts src/api/server-runtime.test.ts src/api/dev-api.test.ts src/ops/paper-restart.test.ts src/runtime/market-engine-runtime.test.ts --maxWorkers=2` | **54 passed** in 5 files |
| `pnpm --filter @arbix/market-engine exec vitest run --maxWorkers=2` | **527 passed** in 32 files |
| `pnpm --filter @arbix/dashboard exec vitest run src/components/shell.test.tsx src/api.test.ts --maxWorkers=2` | **26 passed** in 2 files |
| `pnpm --filter @arbix/dashboard test --maxWorkers=2` | **67 passed** in 10 files |
| `pnpm typecheck` | **Passed** |
| `pnpm build` | **Passed** |
| `git -c safe.directory=D:/Dream/arbix-ai-starter/arbix-ai diff --check` | **Passed** |

## OPS-02 harness checkpoint

OPS-02 automated acceptance ran on 2026-12-17 on the local worktree based on `0f81166`, using Node 24.11.0 and pnpm 12.28.0 on Windows. Tests used an in-memory fallback and per-scenario SQLite directories. Windows child processes ran with normal process permissions.

| Command | OPS-02 result |
| --- | --- |
| `pnpm --filter @arbix/market-engine exec vitest run src/ops/paper-restart.test.ts src/adapters/orderbook-adapter-shutdown.test.ts src/persistence/execution-persistence-repository.test.ts src/portfolio/paper-trade-executor.test.ts --disableConsoleIntercept --maxWorkers=2` | **146 passed** in 4 files, included in the engine suite |
| `pnpm --filter @arbix/market-engine exec vitest run --maxWorkers=2` | **523 passed** in 31 files |
| `pnpm --filter @arbix/dashboard exec vitest run src/api.test.ts src/components/shell.test.tsx src/pages/OrderBooks.test.tsx --maxWorkers=2` | **31 passed** in 3 files, included in the dashboard suite |
| `pnpm --filter @arbix/dashboard test --maxWorkers=2` | **66 passed** in 10 files |
| `pnpm typecheck` | **Passed** |
| `pnpm build` | **Passed** |
| `git -c safe.directory=D:/Dream/arbix-ai-starter/arbix-ai diff --check` | **Passed** |

## OPS-01 checkpoint

OPS-01 was verified on 2026-12-17 in the working tree based on `7074698`. Engine checks used `ARBIX_DATABASE_PATH=:memory:` as a fallback and isolated temporary files for restart tests. The existing Windows writer-lock and onboarding CLI subprocess tests ran with normal process permissions.

| Command | OPS-01 result |
| --- | --- |
| `pnpm --filter @arbix/market-engine exec vitest run src/runtime src/api src/market/market-discovery.test.ts src/adapters/websocket-shutdown.test.ts src/adapters/orderbook-adapter-shutdown.test.ts src/persistence src/portfolio` | **348 passed** in 14 files, included in the engine suite |
| `pnpm --filter @arbix/dashboard exec vitest run src/components/shell.test.tsx src/api.test.ts` | **24 passed** in 2 files, included in the dashboard suite |
| `pnpm --filter @arbix/market-engine exec vitest run` | **520 passed** in 30 files |
| `pnpm --filter @arbix/dashboard test` | **65 passed** in 10 files |
| `pnpm typecheck` | **Passed** |
| `pnpm build` | **Passed** |
| `git diff --check` | **Passed** |

ACC-01 acceptance at `7074698` passed 512 engine tests and 61 dashboard tests, including 368 focused engine tests. The earlier Phase 6.7 handoff at `455c6d1` reported 496 engine tests and 61 dashboard tests passing, including 352 focused engine tests. Both recorded passing typecheck, build and Git diff checks. [AUD-01 through AUD-11](SAFETY_INVARIANTS.md#independent-capital-acceptance)

## Commands

From the repository root with dependencies installed per the [README](../README.md), first run focused cases for the changed area. These documented commands use the package scripts and Vitest paths present in the checkout.

```powershell
pnpm --filter @arbix/market-engine exec vitest run src/config src/api src/persistence src/runtime src/portfolio
pnpm --filter @arbix/market-engine typecheck
```

Run full verification for an acceptance or financial implementation batch.

```powershell
pnpm --filter @arbix/market-engine exec vitest run
pnpm --filter @arbix/dashboard test
pnpm typecheck
pnpm build
git diff --check
```

For focused investigation, append a Vitest `-t` pattern or name specific test files. Use the documented temporary fixtures for on-disk tests. An isolated shell can set `$env:ARBIX_DATABASE_PATH = ':memory:'` as a safe fallback. File-backed restart and writer-lock tests still require explicit temporary file paths. A sandbox or platform failure when spawning a test subprocess is a failed check until the permitted test actually passes. Record its cause and evidence, and keep the assertion intact.

## Test organization

| Area | Representative tests and assertions |
| --- | --- |
| Market and rule unit tests | Venue REST discovery, invalid/missing metadata and order sizes, increments and limits. [Discovery](../apps/market-engine/src/market/market-discovery.test.ts) · [Rules](../apps/market-engine/src/market/trading-rules.test.ts) |
| WebSocket/book tests | Venue snapshot and delta sequences, stale/invalid books, socket failure and teardown, and shared manager state. [Binance sequence](../apps/market-engine/src/adapters/binance/binance-sequence.test.ts) · [Bybit](../apps/market-engine/src/adapters/bybit/bybit-orderbook-client.test.ts) · [OKX](../apps/market-engine/src/adapters/okx/okx-orderbook-client.test.ts) · [Book](../apps/market-engine/src/orderbook/order-book.test.ts) · [Adapter shutdown](../apps/market-engine/src/adapters/orderbook-adapter-shutdown.test.ts) |
| Scan and profit unit tests | Executable depth and VWAP estimates, fee estimates, both leg directions, trading rule/rejection diagnostics, and candidate ranking. [VWAP](../apps/market-engine/src/arbitrage/vwap-calculator.test.ts) · [Depth profit](../apps/market-engine/src/arbitrage/depth-profit-calculator.test.ts) · [Scanner](../apps/market-engine/src/arbitrage/arbitrage-scanner.test.ts) |
| Capital and wallet unit tests | USD 50 boundary and lower ceilings, invalid inputs, aggregate/global and exchange limits, reserved assets, ownership, release/rollback and staged wallet batches. [Capital manager](../apps/market-engine/src/portfolio/capital-allocation-manager.test.ts) · [Wallet](../apps/market-engine/src/portfolio/virtual-wallet.test.ts) · [Startup config](../apps/market-engine/src/api/server-config.test.ts) |
| Persistence and rollback | Schema version and migrations, active writer exclusion, durable reopen, capital configuration transactions, duplicate protection and invalid state. [Database](../apps/market-engine/src/persistence/database.test.ts) · [Repository](../apps/market-engine/src/persistence/execution-persistence-repository.test.ts) |
| Execution, settlement and restart integration | Paired fill, confirmed zero fill, recovery, unresolved reservation retention, SQLite trigger failures, durable commit preceding memory, exact baseline and ledger restart, and hydration write protection. [Executor](../apps/market-engine/src/portfolio/paper-trade-executor.test.ts) |
| Legacy onboarding | v1/v2, byte-preserving dry-run, stale approval state, backup, lock, idempotency and rollback on write or post-insert validation failure. [Onboarding fixtures](../apps/market-engine/src/portfolio/paper-trade-executor.test.ts#L2977) |
| Risk and lifecycle | Risk boundaries, cooldown, reconciled outcomes, start/stop races, drain, timeout, late outcomes and adapter shutdown. [Risk](../apps/market-engine/src/risk/risk-manager.test.ts) · [Tracker](../apps/market-engine/src/runtime/execution-tracker.test.ts) · [Runtime](../apps/market-engine/src/runtime/market-engine-runtime.test.ts) · [Shutdown](../apps/market-engine/src/api/server-shutdown.test.ts) |
| API integration | Fastify injection tests for request shape, configuration, state-preserving rejection, persistent restart and status. [App](../apps/market-engine/src/api/app.test.ts) · [Server runtime](../apps/market-engine/src/api/server-runtime.test.ts) · [Capital config](../apps/market-engine/src/config/capital-allocation-config.test.ts) |
| Dashboard | Wire decoding, partial endpoint errors, polling/control behavior, and paper, risk, scanner, market, book and system rendering. [API](../apps/dashboard/src/api.test.ts) · [Shell](../apps/dashboard/src/components/shell.test.tsx) · [Paper trading](../apps/dashboard/src/pages/PaperTrading.test.tsx) · [System monitor](../apps/dashboard/src/pages/SystemMonitor.test.tsx) |

### Fixture and failure design

- Use `:memory:` for single-session tests and a per-test temporary directory for real migration, writer lock, restart or crash-boundary cases. Close all handles before reopening or removing fixture files. Any fixture that edits persisted state or adds a trigger must own its temporary path. Never target the app database.
- Mock discovery/venue sockets for deterministic integration. Use narrow transaction failure injection, such as an aborting SQLite trigger at a specific write or a controlled failure between durable commit and memory publication. Assert both durable and in-memory state, including accounting event identities and holds.
- Inspect existing tests before adding cases. Test retries, failure after the first durable mutation, and valid recovery from an unresolved fully hydrated state. Use exact Decimal representations for boundary checks.

## Acceptance gates

| Gate | Required evidence |
| --- | --- |
| ACC-01 capital and persistence | Findings for AUD-01–11, exact callers and guards, reproducible fixture outcomes, correct order and exposure on both venues, idempotent retries, fail-closed diagnostics and no unexpected mutation. Run the focused and full command sets. |
| OPS-01 shutdown and emergency | Verified admission gating, timeout escalation, unresolved exposure reporting, file-backed restart, reset prerequisites and dashboard controls. |
| OPS-02 operational paper soak | Exact deterministic accounting and restart acceptance, short public connectivity and teardown, then operator-approved 30-minute, 2-hour and 24-hour evidence. [Public soak procedure](OPS_02_PUBLIC_SOAK.md) |
| Any account integration or live change | Explicit prior user approval and separate acceptance plan. The current suites exercise public market data and simulated accounting. |

## ACC-01 regression evidence

| Test location | Evidence |
| --- | --- |
| [Executor integration](../apps/market-engine/src/portfolio/paper-trade-executor.test.ts) | Same-repository wiring, durable hold before first wallet callback, direct call rejection, lost acknowledgement, two-leg fee-inclusive exposure, repriced fill and recovery bounds, poisoned write session, risk rollback, and pending/partial/unknown holds after API stop and restart. |
| [Repository](../apps/market-engine/src/persistence/execution-persistence-repository.test.ts) | Missing or mismatched reservation, unsupported venue capacity, aggregate cap, nested commit rejection, and wallet first-write validation against the baseline. |
| [Existing atomic settlement and restart](../apps/market-engine/src/portfolio/paper-trade-executor.test.ts) | Paired, confirmed zero-fill and recovery settlement, commit-to-memory failure, idempotent retries, legacy release and exact restart restoration. |
| [Existing runtime, API and shutdown](../apps/market-engine/src/api/server-runtime.test.ts) · [Shutdown exit](../apps/market-engine/src/api/server-shutdown.test.ts) | Protected ceiling, durable configuration, blocked startup, capital writes after failure, adapter cleanup and nonzero process exit on failed shutdown. |

## OPS-01 regression evidence

| Test area | Verified outcome |
| --- | --- |
| [Runtime, API and SQLite](../apps/market-engine/src/runtime/market-engine-runtime.test.ts) | Immediate emergency escalation while graceful stop is pending, duplicate requests, denial of Start and reset, unchanged holds and wallet, file-backed restart, late settlement, explicit reset and Start. Graceful drain timeout, adapter timeout, corrupt control rows, and a failed latch write with interrupted-run fallback. |
| [Signals](../apps/market-engine/src/api/server-shutdown.test.ts) · [WebSocket shutdown](../apps/market-engine/src/adapters/websocket-shutdown.test.ts) | One shared shutdown operation with close and exit reporting, startup cancellation, graceful socket closure and bounded termination. |
| [Dashboard](../apps/dashboard/src/components/shell.test.tsx) · [Wire API](../apps/dashboard/src/api.test.ts) | Emergency control stays available during graceful Stop. Unresolved exposure stays visible. Latch and persistence failures remain visible during telemetry refresh. Reset leaves Start separate. |

## OPS-02 regression evidence

| Acceptance layer | Observed result |
| --- | --- |
| Harness implementation | Completed. The child-process harness owns a temporary file-backed store, uses a fixed UTC clock and models USD and BTC movements independently in integer millionths. `ARBIX_OPS02_CYCLES` accepts 12 to 160 cycles and defaults to 96. The public runner has separate market, sampling, duration and drill options. |
| Deterministic automated acceptance | Passed. The 96-cycle workload took 5.853 seconds. Six child processes exercised clean reopen, a deliberate SIGKILL after the buy committed, held-cycle recovery, an injected final settlement write failure, armed-marker fallback when the latch write was blocked, and clean reset. End state had 97 paired fills, one recovery, 588 ledger rows, 100 risk events, net paper P&L of 27.0306 USDT, and zero active reservations. The settlement fault left both wallet legs durable with the hold still active and risk unchanged until reconciliation. |
| Resource and API checks | After a 12-cycle warm-up, workload heap grew by 1,286,080 bytes post-GC and RSS grew by 55,808,000 bytes. The workload retains financial history, so the fixture records RSS and gates post-GC heap at 32 MiB growth. No network or timer resources survived a workload shutdown. Four virtual feed cycles advanced 16,004 ms, held 2 running timers and 13 listeners per cycle, and left zero active timers and sockets on teardown. Dashboard tests decoded live Fastify fixture responses through the normal browser client and checked rendered lifecycle and book states separately. |
| Short public-market validation | Passed. The supervised BTC/USDT probe ran 20 seconds after synchronization, 30.224 seconds including startup and teardown. All 19 regular polls had fresh books across Binance, Bybit and OKX. Synchronization after discovery took 2.710 seconds and no outage was observed. Median heap grew by 181,632 bytes and RSS fell by 2,318,336 bytes. The live sample had three sockets, 16 listeners and two timers. Teardown had zero sockets, listeners or network and timer handles. Durable financial writes were zero. No live fault drills were selected. |
| Extended public-market acceptance | The approved 30-minute attempt failed the feed stability gate. The stage awaits a full passing rerun, and the 2-hour and 24-hour stages require separate approval. OPS-02 remains TESTED. [30-minute attempt evidence](#ops-02-30-minute-btc-attempt) |

The short public command used a new file in the OS temporary directory. Its JSONL result is `arbix-ops02-public-probe-ba886d75-0dad-44f9-b1a4-8ca5cad07f91.jsonl`, recorded at 10:21:36 to 10:22:03 UTC.

```powershell
$opsProbe = Join-Path ([IO.Path]::GetTempPath()) ('arbix-ops02-public-probe-' + [guid]::NewGuid() + '.jsonl')
pnpm --filter @arbix/market-engine exec node --unhandled-rejections=strict --expose-gc --import tsx src/ops/public-feed-soak.ts --duration-s 20 --warmup-s 2 --sample-ms 1000 --poll-ms 1000 --symbols BTC --scenarios none --out $opsProbe
```

Initial runs reproduced ledger identity drift, failed hydration at the crash boundary, duplicate replay after fingerprint eviction, and the OKX sequence reset issue. Windows sandboxed tsx startup failed with `uv_os_get_passwd` and passed with normal process permissions. Running several verification suites together triggered five-second test timeouts. Serial suite invocations with two workers passed without relaxing existing test deadlines.

For each future run, append its date, implementation/checkpoint or dirty scope, exact command, actual pass/fail/skip counts, and failure evidence to the [development log](DEVELOPMENT_LOG.md). Update the [registry](FEATURE_REGISTRY.md) and [handoff](CURRENT_HANDOFF.md) once the evidence changes a status.

## OPS-02 development startup evidence

- **Incident**. The application writer marker dated 2026-12-12 10:03 UTC named PID 2264. Windows process inventory and signal-zero probes showed the PID was absent. The API child on port 3001 was a diagnostic process with a failed SQLite open, zero admitted work and an unconfirmed in-memory operator latch. A read-only scratch copy of the application database and WAL contained schema v1, zero control rows, and zero execution, ledger, reservation and risk rows. The original owner exit event is unknown.
- **Windows lifecycle**. The installed `tsx watch` implementation used child signals that can terminate workers before cleanup on Windows. The replacement uses IPC disconnect and waits for process exit. The deterministic fixture asserted successive writer ownership, clean stop on reload, a durable emergency latch across a later reload, denied Start until reset, explicit Start after reset, and final lock release. The SIGKILL acceptance fixture now uses the same stale-lock recovery mechanism. Concurrent legacy recovery, reuse of an initialized guard, active ownership, malformed metadata, permission ambiguity and foreign hosts were covered. [Node.js Windows signal behavior](https://nodejs.org/download/release/v24.11.0/docs/api/child_process.html#subprocesskillsignal)
- **Application recovery**. Stopped the known legacy watcher through its dedicated Windows console. Ran `pnpm --filter @arbix/market-engine recover:writer-lock --local <absolute application SQLite path>`. SHA-256 matched for the application SQLite, WAL and SHM files before and after removing the marker. A normal `pnpm --filter @arbix/market-engine dev:api` opened port 3001 and hydrated the existing store. Direct API and the existing Vite proxy agreed on STOPPED with Start allowed, no latch or startup errors, zero trades and reservations, and the USD 50 cap. A later source reload closed the running worker and reopened the store stopped. The development API remains available for the operator.
- **Bounded public and Ctrl+C check**. Ran `pnpm --filter @arbix/market-engine dev:api` with a new temporary `ARBIX_DATABASE_PATH`, `API_PORT=31847` and a USD 30 ceiling. Called Start against that loopback API. Discovery reported 1,419 spot instruments and 14 selected markets. A snapshot showed 42 registered books, 37 valid and 34 within the scanner freshness limit, with fresh data on all three venues. Binance logged transient connection resets and handshake retries. Windows Ctrl+C logged a clean API and SQLite close, and the isolated writer marker and journal sidecars were gone afterward. The terminal wrapper returned the interrupt status. This exercise and the deterministic dashboard tests establish startup and restart behavior. Extended public stability is still pending.
- **Verification history**. The first watcher test exposed a Windows child `close` notification that did not advance reload after disconnection. Waiting for child `exit` completed the handoff. The first full run also caught an overbroad diagnostic emergency gate. Restricting it to sessions without an acquired persistence repository preserved the existing corrupt-control-state regression. The final commands above passed.

## OPS-02 30-minute BTC attempt

**FAIL.** On 2026-12-17 the approved one-poll-per-second BTC/USDT run on clean `8cdc817` synchronized at 10:56:31.277 UTC. It entered teardown at 11:20:40.909 UTC after **24m 09.632s** of observed operation. The harness recorded **24m 19.842s** including initialization and teardown. The 30-minute stage remains pending.

The run used Node 24.11.0 on Windows. The soak API listened on `127.0.0.1:31867`, and an independent Chromium dashboard observed it through a separate Vite proxy on port 31868. The writer PID matched the soak listener and owned a new SQLite file under the run's scratch directory. Binance, Bybit, and OKX traffic used public REST and WebSocket endpoints. The diagnostic API and scanner explicitly report `executionReady: false`. Their routes publish analysis and telemetry while paper execution stays behind separate runtime operations. The isolated $30 startup ceiling, empty wallet, zero exchange allocations, and clear pre-start latch applied. The application database and all three recorded sidecars were byte-identical before and after the attempt.

| Runbook criterion | Evidence and disposition |
| --- | --- |
| Accounting and capital | Passed for the observed interval. The per-poll accounting assertions and the persisted-data and stopped-marker checks at teardown passed. There were zero simulated trades, financial writes, reservations, or active exposure, and the isolated $30 limit stayed fixed. The earlier 527-engine and 67-dashboard acceptance supplies deterministic execution, balance and latch coverage. |
| Process health | Failed the stage success criterion. The final result was `passed: false` and exit code 1 from the feed recovery gate. There were zero unexpected crashes or unhandled errors. The harness completed all four planned drills and performed its failure teardown. |
| Feed stability | Failed. **1,157 of 1,222** regular polls were fresh on all venues (**94.68%**, versus 99% required). Initial synchronization after discovery took 2.180 s. The stale, socket-drop, graceful and emergency drills recovered in 1.079 s, 4.064 s, 2.073 s and 2.045 s respectively. The socket-drop drill forced all three venue sockets closed and each adapter synchronized a fresh book. Two unplanned age-limit dips without a socket close recovered in 2.183 s and 2.156 s. The terminal outage exceeded 60 seconds and remained unresolved at shutdown. |
| Staleness and teardown | Passed the observed checks. The pause produced six rejected scanner directions and zero candidates. During the terminal outage all three book timestamps stopped advancing within 26 ms of one another. OKX reported a heartbeat timeout and Bybit reported disconnects and a reconnect handshake timeout. Windows recorded three connectivity-level changes from 11:19:39.331 to 11:19:42.125 UTC, coincident with the stall. This evidence supports a shared connectivity disruption, with its underlying cause unconfirmed. The scanner continued to reject stale books. Teardown returned to zero books, sockets, and listeners and the initial network/timer resource baseline. Filesystem evidence observed WAL, SHM and writer lock removal while the isolated database file still existed. The process exited and removed its scratch store. |
| Growth | Incomplete at the required duration. The first and last five available fresh samples gave a post-GC heap increase of **1,443,880 bytes** and RSS decrease of **18,468,864 bytes**. Healthy samples had three sockets, 16 listeners and two heartbeat timers after recovery. The runner stopped before its full-window resource comparison. |
| Operator view | Passed the observed checks. The isolated dashboard rendered RUNNING and fresh books, stale books, STOPPED with unavailable books, a persisted emergency latch, reset eligibility, and fresh books after Start. Browser capture recorded 94 status reads, zero unexpected browser errors, and zero responses indicating execution readiness. Sequence-gap and reset correctness remains covered by the completed deterministic adapter tests. |

The original JSONL records `maxOutageMs: 2183`, which covered recovered outages and omitted the terminal one. The interval from terminal degradation to the first teardown socket closure gives a **60.688 s lower bound**. The runner now includes unrecovered outages in the maximum, records the observed window, and emits venue status at degradation and timeout. Scheduled drills wait for a detected unplanned outage to recover so the outage remains eligible for the recovery deadline. The focused outage regression passed. The feed thresholds and production adapters were unchanged.

An initial PowerShell invocation expanded the unquoted comma list and stopped in argument validation before opening a database or connecting to a feed. The measured attempt used the quoted runbook value:

```powershell
$opsDir = Join-Path (Get-Location) 'tmp/ops-02-30m-20261217-105625-92b551'
$env:TEMP = Join-Path $opsDir 'scratch'
$env:TMP = $env:TEMP
$env:ARBIX_DATABASE_PATH = ':memory:'
$env:TSX_DISABLE_CACHE = '1'
pnpm --filter @arbix/market-engine exec node --unhandled-rejections=strict --expose-gc --import tsx src/ops/public-feed-soak.ts --duration-s 1800 --symbols BTC --poll-ms 1000 --sample-ms 10000 --warmup-s 60 --scenarios 'stale,socket-drop,graceful,emergency' --port 31867 --view-s 20 --out (Join-Path $opsDir '30m.jsonl')
```

Post-attempt checks ran `pnpm --filter @arbix/market-engine exec vitest run src/ops/public-feed-outage.test.ts --maxWorkers=2` (2 passed), `pnpm typecheck` and `git diff --check`. Local machine-readable evidence includes the [attempt summary](../tmp/ops-02-30m-20261217-105625-92b551/acceptance-summary.json), [runner JSONL](../tmp/ops-02-30m-20261217-105625-92b551/30m.jsonl), and [SQLite closure receipt](../tmp/ops-02-30m-20261217-105625-92b551/sqlite-close-evidence.json). The same ignored evidence directory contains dashboard screenshots, dashboard JSONL, Windows connectivity events, and console logs.
