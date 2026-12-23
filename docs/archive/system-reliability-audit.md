> **Historical record.** This document is outside the active Binance-only product. Use its recorded checkpoint for evidence and isolated rollback review. [Archive index](README.md)

# System Reliability Audit

## Scope and safety posture

The market-engine remains paper-only. Scanner opportunities and runtime status
keep `executionReady: false`; no private trading APIs, order placement, or
credential handling were added. Financial order-rule checks use Decimal.js.
Exchange wallets and reservations continue to be accounted for independently.

This audit covers the market-engine source and its unit/lifecycle tests. It does
not certify production readiness or use live exchange connections in tests.

## Findings

### High — API host override could expose unauthenticated control routes (fixed)

The API defaulted to `127.0.0.1`, but `API_HOST` accepted arbitrary addresses,
including wildcard and LAN interfaces. The server now accepts only literal
`127.0.0.1` or `::1`; other values fail startup. There is still no
authentication, so the API must remain loopback-only.

### High — malformed/recovering WebSocket streams could leave stale books valid (fixed)

The core Binance, Bybit, and OKX clients now invalidate affected book state and
leave the connected state when malformed messages, invalid levels, subscription
errors, stale snapshots, or detected sequence gaps occur. A fresh snapshot is
required before deltas can restore a usable book. Binance snapshot REST requests
also have a 15-second timeout. Connection-generation checks continue to reject
late callbacks.

Bybit's documented spot stream uses update ID `u` and can reset with `u = 1`;
it does not document contiguous IDs. The adapter therefore handles reset
snapshots and ignores old/duplicate IDs, but does not infer a gap from skipped
IDs. See the [Bybit order-book documentation](https://bybit-exchange.github.io/docs/v5/websocket/public/orderbook).

### Medium — market rules were incomplete for market-order checks (fixed)

Discovery now carries available price bounds, tick size, market lot size,
quantity bounds, and applicable notional bounds. Market-order checks validate
all supplied book prices against tick and price bounds, and validate configured
quantity/notional maxima. Missing required tick, step, minimum quantity, or
quote minimum notional remains non-executable. Binance market filters are
selected separately from limit-order lot filters and notional limits are used
only when their market-applicability flags are true.

OKX `minSz` remains base-asset quantity metadata; it is never interpreted as
quote-currency notional. If a venue does not provide the quote minimum required
by the current generic validator, that market remains incomplete and cannot
produce a candidate.

### Medium — Bybit spot discovery sent an unsupported pagination parameter (fixed)

The spot instruments endpoint does not support pagination; the `limit=1000`
query parameter was removed. Its response is consumed as one complete spot
listing. Binance's exchange-info endpoint and OKX's spot instruments endpoint
are also queried as whole-list endpoints; no cursor-based pagination was
present in those paths.

### Medium — a partial restart discovery could replace prior complete metadata (fixed)

Discovery now reports failed exchanges. Runtime status exposes them, and a
restart with prior metadata fails closed if any provider fails or if a previously
complete market is returned with malformed/incomplete required rules. The last
complete snapshot is retained and runtime enters `ERROR`; it does not start
adapters against that stale snapshot. A first-ever discovery can still proceed
with successful providers only, with failed providers visible in status.

### Medium — metadata has no periodic refresh or provider timestamp (remaining)

Metadata is fetched during runtime startup/restart only. There is no background
refresh interval or exchange-provided metadata age check. A successful response
with still-valid but stale values cannot be detected from the current API
responses. Implementing periodic refresh safely requires a defined adapter
resubscription/update barrier; it is intentionally deferred.

### Medium — critical state is process-local and histories grow without bounds (remaining)

The following objects are in memory only:

- `VirtualWallet`: per-exchange balances, transaction journal, and transaction
  IDs.
- `CapitalAllocationManager`: active global/per-exchange limits, active and
  released reservations, and reservation ownership.
- `ExecutionTracker`: cycle/leg status, resolution, recovery records, and cycle
  IDs.
- `PaperTradeExecutor`: execution contexts, committed recovery details,
  accounted recovery IDs, trades, and opportunity de-duplication state.
- `RiskManager` / `TradeCooldown`: daily P&L/trade count, failure count, and
  cooldown state.
- `MarketEngineRuntime` and the order-book manager: discovery metadata, selected
  markets, current books, connection state, and exchange stream sequence state.

`ExecutionTracker` cycles, wallet transactions, reservations, execution
contexts, recovery records, and trades are not pruned. They can grow over a
long-running process. No history is truncated in this change because doing so
could discard state required for audit or recovery.

#### Required startup recovery before persistence is introduced

1. Restore wallet balances and transaction journals separately for every
   exchange; never net or transfer inventory between venues.
2. Restore capital limits, reservation IDs/owners, execution cycles, leg
   outcomes, and every recovery ID and committed/uncommitted recovery record
   before adapters or execution services can accept new work.
3. Reconcile each committed recovery against its recorded wallet before/after
   balances. If wallet commit succeeded but tracker recording did not, retry
   tracker reconciliation with that same recovery ID and never execute its
   wallet batch again.
4. Keep reservations active for unknown/unresolved cycles and committed
   recoveries not yet confirmed by tracker state. Release only after wallet and
   tracker state are consistent and resolved.
5. Treat missing, contradictory, or externally changed balances as unresolved;
   do not synthesize fills, reverse fills, or adjust balances to force a match.
   Require operator reconciliation and keep new execution disabled.
6. Only start market-data/runtime services after restored state passes all
   checks. A process restart alone is not evidence that an unresolved cycle is
   safe.

No database or persistence abstraction was added. The existing paper-only
runtime has no real-money execution path, but its simulated state resets on
process restart; it must not be used to claim durable recovery.

### Medium — API request shape validation was permissive (fixed)

`POST /capital` now rejects non-object bodies, arrays, unknown fields, unknown
exchange keys, malformed values, and unsafe limits before calling the capital
manager. The manager continues to enforce the configured safety ceiling,
allocation totals, active reservations, and active/unresolved execution
restrictions atomically.

## Lifecycle, cleanup, and test coverage

- Runtime startup tracks adapters before starting them and stops every
  configured adapter after a partial startup failure. Shutdown shares one
  promise, waits for unresolved executions and asynchronous adapter shutdown,
  and preserves `ERROR` after failure.
- The core adapters invalidate books on disconnect and stop reconnect,
  heartbeat, delayed-connection, and snapshot-retry timers. Binance buffers are
  capped while synchronizing; the sequence replay stress test covers 1,000
  updates.
- Scanner and executor operations are synchronous on the Node event loop; no
  worker-thread shared-state concurrency is implemented.
- Tests use mocked sockets, controlled promises, and fake timers. Manual
  `test-*` scripts are not automated live-exchange integration tests.
- The legacy single-symbol demonstration clients used by `src/main.ts` remain
  separate from the multi-symbol adapters used by `MarketEngineRuntime`; their
  lifecycle behavior should be consolidated before treating that demo entry
  point as a production service.

## Deliberately deferred

- Durable persistence and automatic restart reconciliation.
- Periodic metadata refresh and age guarantees.
- Authentication; the API is restricted to literal loopback interfaces.
- Consolidating the legacy demonstration entry point and clients.
- Live trading, private APIs, deposits, withdrawals, dashboard work, or any
  change that enables execution.
