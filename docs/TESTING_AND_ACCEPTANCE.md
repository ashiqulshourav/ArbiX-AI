# Testing and acceptance

## Last recorded verification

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
| OPS-02 operational paper soak | Approved run duration/workloads, reconnect and clean/dirty restart trials, financial snapshots and failure diagnostics. Prove no accounting drift or duplicated records. |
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

Extended paper operation with public feeds and restart drills remains the OPS-02 gate. [Roadmap](DEVELOPMENT_ROADMAP.md)

For each future run, append its date, implementation/checkpoint or dirty scope, exact command, actual pass/fail/skip counts, and failure evidence to the [development log](DEVELOPMENT_LOG.md). Update the [registry](FEATURE_REGISTRY.md) and [handoff](CURRENT_HANDOFF.md) once the evidence changes a status.
