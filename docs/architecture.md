# Architecture

ArbiX-AI is a Binance-only Spot and USDⓈ-M Futures trading ecosystem under development. The unified terminal, guarded paper profiles and combined portfolio gate have offline verification. Wider data acquisition, strategy research, supervised acceptance and Production deployment remain in the roadmap. [Project master](PROJECT_MASTER.md) · [Current handoff](CURRENT_HANDOFF.md)

## Workspace and process boundaries

| Package | Technology and responsibility | Entry points |
| --- | --- | --- |
| `apps/market-engine` | Node.js, TypeScript, tsx, Fastify, ws, Decimal.js, and better-sqlite3. It owns public data ingestion, paper execution, accounting, and runtime controls. | [API server](../apps/market-engine/src/api/server.ts) · [Package scripts](../apps/market-engine/package.json) |
| `apps/dashboard` | React 18, React Router, and Vite. It decodes HTTP payloads, displays status, and calls paper Start and Stop. | [App](../apps/dashboard/src/App.tsx) · [API client](../apps/dashboard/src/api.ts) · [Vite config](../apps/dashboard/vite.config.ts) |
| `packages/shared-types` | Product-qualified terminal, Binance catalogue, market intelligence and research projections. | [Exports](../packages/shared-types/src/index.ts) |

pnpm workspaces cover both apps and the shared type package. TypeScript is strict, with an ES2022 target and NodeNext shared defaults. The Binance adapters, market discovery and book types use local contracts. The dashboard owns its wire decoders. Vitest runs engine and dashboard tests. The build performs no-emit type checks and builds frontend assets through Vite. [Workspace](../pnpm-workspace.yaml) · [TypeScript base](../tsconfig.base.json) · [Root scripts](../package.json)

`scripts/Start-Arbix.ps1` is the product launcher. A single Fastify process binds `127.0.0.1:5173` and serves the verified dashboard and its same-origin terminal API. The launcher takes the checkout guard before opening a financial ledger. The paper ledgers retain independent writer guards. Fixture preview opens no financial ledger. An explicit paper profile opens stopped and automation requires separate opt-in. The offline shadow CLI reads isolated files. It registers no Fastify routes and cannot call a paper executor. [Operator runbook](CENTRAL_APPLICATION_RUNBOOK.md) · [Research isolation](RESEARCH_WORKSPACE.md#isolated-ethusdt-shadow-research)

## Target Binance architecture

```mermaid
flowchart LR
    Markets["Binance Spot and USDⓈ-M public market data"] --> Catalog["Product-qualified eligibility catalogue"]
    Catalog --> Data["Budgeted shared candles, trades and depth"]
    News["Timestamped crypto news and public social statements"] --> Analysis["Analysis and market regimes"]
    Data --> Analysis
    Analysis --> Research["Versioned strategies and evidence"]
    Research --> Risk["Combined portfolio risk admission"]
    Risk --> Spot["Spot paper ledger"]
    Risk --> Futures["Futures paper ledger and leverage manager"]
    Spot --> Terminal["Unified terminal"]
    Futures --> Terminal
    Data --> Terminal
```

The offline catalogue supports a full supplied Binance Spot or USDⓈ-M symbol list. Market acquisition and active enrollment remain separate work. Product-qualified identities separate the same symbol across markets. The shared market-data layer supplies candle, depth, volume, volatility, indicator and regime projections. Candle patterns, Smart Money Concepts (SMC), structure and timestamped external news and public statements are planned inputs. Strategy promotion requires reproducible backtests, walk-forward validation and live paper evaluation.

Separate product ledgers own balances, fills, funding, positions and recovery. Paper admission enforces shared capital, gross and correlated exposure and loss bounds. Futures LONG and SHORT require margin and liquidation checks and durable SL/TP. The policy defaults to NORMAL and chooses the lowest eligible leverage, with independent approval for HIGH. Supervised acceptance and live margin parity remain pending. [Safety invariants](SAFETY_INVARIANTS.md)

The planned release layout uses separate `Development/` and `Production/` folders with distinct settings and SQLite state. `Production/releases/<version>/` holds immutable verified artifacts. `Production/state/` and `Production/backups/` hold independent state and consistent backups. A release procedure must record artifact and schema versions, verify backup and restore, stop processes and release writers before switching, and prove schema compatibility or use an approved reconciled restore before rollback. Development and Production remain design boundaries. No Production deployment has been accepted. [Roadmap](DEVELOPMENT_ROADMAP.md#binance-product-roadmap)

## Archived cross-exchange architecture

The diagram and multi-venue sections below describe historical runtime and recovery paths. Use checkpoint `91ad170` to inspect the removed source paths. The active terminal implementation is documented in [Binance trading terminal foundation](#binance-trading-terminal-foundation) and [Binance Spot paper Phase 2](#binance-spot-paper-phase-2). [Archived source](LEGACY_ARBITRAGE_REFERENCE.md#recover-archived-source)

```mermaid
flowchart LR
    REST["Public spot instrument REST"] --> DISC["Discovery and market mapping"]
    DISC --> RT["MarketEngineRuntime"]
    RT --> WS["Binance, Bybit, OKX public WS clients"]
    WS --> BOOK["OrderBook and multi-coin manager"]
    BOOK --> SCAN["Arbitrage scanner and rule checks"]
    RT -->|scan on request| SCAN
    WEB["React dashboard"] <-->|local HTTP| API["Fastify API"]
    API --> RT
    RT --> EXEC["PaperTradeExecutor in-process service"]
    EXEC --> WALLET["VirtualWallet"]
    EXEC --> RISK["RiskManager and cooldown"]
    EXEC --> CAP["CapitalAllocationManager"]
    EXEC --> TRACK["ExecutionTracker"]
    EXEC --> REPO["ExecutionPersistenceRepository"]
    CAP -->|validated configuration commit| REPO
    REPO <-->|SQLite transactions| DB["EngineDatabase"]
```

The runtime wires the simulator and scanner as separate capabilities. The route map exposes a scan and diagnostics. The optional PAPER-01 coordinator triggers the same scanner from local order-book updates and submits through the in-process executor. Paper execution and recovery remain in-process methods. [Runtime](../apps/market-engine/src/runtime/market-engine-runtime.ts) · [API](../apps/market-engine/src/api/app.ts)

## Market data and opportunity detection

1. Explicit Start loads public spot instruments and seeds the runtime's rule catalogue. It selects configured USDT markets with at least two venues and opens feeds for those native identities. A running runtime with selected markets requests metadata once from each venue 60 seconds after the preceding discovery or refresh finishes. Each venue's last successful update expires after five minutes on a monotonic clock. A failed or empty venue response retains the last known rules until expiry. A successful catalogue that omits a known instrument, changes its native identity, contains ambiguous rows, or removes or corrupts a previously known rule makes the affected market unavailable immediately. A valid refresh restores eligibility for the enrolled identity. An explicit stop and Start enroll new listings or native identities. Stop cancels the timer and aborts in-flight refresh. [Discovery](../apps/market-engine/src/market/market-discovery.ts) · [Metadata policy](../apps/market-engine/src/market/market-rule-metadata.ts) · [Runtime](../apps/market-engine/src/runtime/market-engine-runtime.ts)
2. Binance opens a depth stream per symbol, buffers deltas while retrieving a REST snapshot, and replays consistent updates. Bybit batches subscriptions on a shared public spot socket with snapshot/delta processing and heartbeat. OKX opens public books per symbol and checks the previous sequence before accepting a delta, including a venue reset to a smaller linked sequence. Opt-in Gate.io uses one shared public `spot.obu` connection for 50-level snapshots and contiguous deltas. Gate.io scanner freshness uses the venue timestamp capped at receipt time. The clients invalidate books on failure and manage reconnections. [Binance client](../apps/market-engine/src/adapters/binance/binance-orderbook-client.ts) · [Binance replay](../apps/market-engine/src/adapters/binance/binance-sequence.ts) · [Bybit client](../apps/market-engine/src/adapters/bybit/bybit-orderbook-client.ts) · [OKX client](../apps/market-engine/src/adapters/okx/okx-orderbook-client.ts) · [Gate.io client](../apps/market-engine/src/adapters/gate/gate-orderbook-client.ts)
3. `OrderBook` stages snapshots in fresh maps and validates both sides of a delta before applying its changes. Zero quantity removes a price level. Retained levels store exact Decimal sort keys, while reads return detached price and quantity strings. The manager indexes by exchange and common symbol and tracks a separate connection state. Scanner eligibility depends on validity, connection, and freshness. [Book](../apps/market-engine/src/orderbook/order-book.ts) · [Manager](../apps/market-engine/src/orderbook/multi-coin-orderbook-manager.ts) · [Health monitor](../apps/market-engine/src/orderbook/orderbook-health-monitor.ts)
4. `scanArbitrage` evaluates ordered venue pairs using current eligible metadata, the configured base quantity, sorted top book levels, and the default 2-second book-age threshold. VWAP walks depth on each side, and the depth calculator estimates quote cost, proceeds, fees, profit, and ROI. The scanner records expired or unavailable metadata separately from book freshness and rule violations. The market view can show retained values with venue status from `/status`. Returned opportunities include book snapshots and are sorted by estimated net profit. [Scanner](../apps/market-engine/src/arbitrage/arbitrage-scanner.ts) · [Trading rules](../apps/market-engine/src/market/trading-rules.ts)

The current fee table estimates a 0.1% taker fee for Binance, Bybit, and OKX. Current paper defaults charge quote. The simulator supports base and explicit third-asset fee modeling, with requisite valuation inputs for a third asset. Decimal values in the market and execution path use strings and Decimal.js. The numeric `calculateNetProfit` and ticker modules are separate research helpers. [Fee model](../apps/market-engine/src/config/trading-fees.ts) · [Numeric helper](../apps/market-engine/src/arbitrage/profit-calculator.ts) · [Ticker store](../apps/market-engine/src/market/market-store.ts)

The interactive API runtime attaches an opportunity recorder to completed on-request scans while admission is open in RUNNING. It consumes scalar results and diagnostic counters from that scan. It keeps the prior positive route set and bounded UTC-hour totals, with no retained books, independent scan timer, or extra feed. Recorded routes use symbol, ordered venue pair, and configured quantity. The API returns this history only on `GET /arbitrage?summary=1`, which the Scanner page uses within its existing refresh. PROF-02 and the OPS-02 harness construct their own runtimes without the recorder. [Recorder](../apps/market-engine/src/arbitrage/opportunity-recorder.ts) · [Operator guide](LEGACY_ARBITRAGE_REFERENCE.md#opportunity-history)

The same recorder starts a session counter at the runtime's RUNNING transition and freezes elapsed time when admission closes. It uses monotonic adjacent scan intervals and counts fresh samples via the scanner's existing evaluated-direction signal. After the drain it reads newly admitted, durably released USDT cycles. Paired net uses actual paper leg notionals and fee quote values, and recovered net uses final recorded accounting. The report carries the stop result and keeps those values separate from opportunity estimates. [Ledger projection](../apps/market-engine/src/persistence/session-paper-pnl.ts) · [Session research](LEGACY_ARBITRAGE_REFERENCE.md#session-profitability-research)

PAPER-01 subscribes to enrolled USDT books on approved paper venues only when the operator enables it and starts a healthy file-backed runtime. A single timer coalesces notifications into one changed-market scan per second, then rechecks at most one route after 250 ms with a one-second deadline. It stores route metadata and book observation times for the recheck. Route and size deduplication consumes each observed positive episode once. The executor's existing durable opportunity key stores the rechecked book-pair identity for automated calls. [Coordinator](../apps/market-engine/src/runtime/paper-execution-coordinator.ts) · [Executor](../apps/market-engine/src/portfolio/paper-trade-executor.ts)

Phase 1 checks the scanner's positive candidates against the current rules, depth and fees, available wallet assets, active holds, capital and risk before comparing net USDT. Equal net estimates use a deterministic ordered-route key. The paper executor shares its validation and wallet planning with the read-only admission path. The read-only risk check projects current daily limits and cooldown without changing their counters. Delayed recheck repeats admission before the submission counter advances. The existing executor revalidates and owns the durable hold, execution and settlement. [Coordinator](../apps/market-engine/src/runtime/paper-execution-coordinator.ts) · [Admission](../apps/market-engine/src/portfolio/paper-trade-executor.ts)

Stop and an emergency latch detach listeners and cancel the delayed callback before feed teardown. The executor retains ownership of admission, accounting, reservations and settlement. A reported unresolved cycle or execution fault pauses the coordinator. The existing durable control marker and recovery gates govern restart. [Safety invariants](SAFETY_INVARIANTS.md)

## Paper execution, risk, and inventory

Gate.io is eligible for public market diagnostics only. The executor rejects Gate.io before reservation, and the existing paper exchange allowlists continue to govern ledger, inventory and capital configuration. [Gate.io acceptance](TESTING_AND_ACCEPTANCE.md#mkt-02-gateio-public-spot-acceptance)

New runtime-owned paper cycles resolve both legs against the eligible venue catalogue before reservation. Rule changes therefore reach admission even when a caller holds an older copy of the market. Existing cycles keep their holds and use the established settlement and reconciliation paths. [Executor](../apps/market-engine/src/portfolio/paper-trade-executor.ts) · [Runtime](../apps/market-engine/src/runtime/market-engine-runtime.ts)

The runtime-owned executor revalidates opportunity identity, freshness, rule and fee inputs, wallet availability, and master state. Risk evaluation checks UTC daily limits, cooldown, minimum profit, and buy cost plus fee against its separate trade exposure limit. The capital manager applies the hard USD 50 maximum, protected startup ceiling, active global limit, and venue allocations. For USDT-quoted paper cycles it holds the larger of the two fee-inclusive notionals on **each** exchange. Wallet checks reserve the buy quote debit and the sell base quantity plus any base-denominated sell fee. During repricing and recovery the executor rejects work outside the held bounds, and wallet debits preserve other cycles' holds. Wallet and risk views exposed by the runtime permit reads. [Executor](../apps/market-engine/src/portfolio/paper-trade-executor.ts) · [Risk manager](../apps/market-engine/src/risk/risk-manager.ts) · [Capital manager](../apps/market-engine/src/portfolio/capital-allocation-manager.ts)

`VirtualWallet` owns independent exchange/asset balances and simulated transaction history. `executeBatchWithCommit` calculates all movements for that batch, calls the persistence callback, then updates memory with the committed ledger IDs when persistence is enabled. The buy and sell legs can commit independently, so a failure of the later leg can leave real **simulated** residual exposure. The tracker distinguishes active, unresolved, and resolved cycles. Two authoritative zero fills without wallet changes can resolve without a trade. A recovery simulates an offset on the venue holding the exposure. Unknown outcomes must be reconciled before a capital release. [Wallet](../apps/market-engine/src/portfolio/virtual-wallet.ts) · [Tracker](../apps/market-engine/src/runtime/execution-tracker.ts) · [Executor](../apps/market-engine/src/portfolio/paper-trade-executor.ts)

```mermaid
sequenceDiagram
    participant C as In-process caller
    participant E as PaperTradeExecutor
    participant M as Capital manager
    participant T as Execution tracker
    participant W as Virtual wallet
    participant P as Repository and SQLite
    C->>E: Request paper execution
    E->>M: Reserve on both venues
    E->>T: Begin cycle
    E->>M: Associate reservation with cycle ID
    E->>P: Commit cycle, context, legs, and reservation
    alt Creation succeeds
        loop Each reported fill leg
            E->>W: Stage venue wallet batch
            W->>P: Commit leg and ledger rows
            P-->>W: Commit success
            W->>W: Apply in-memory wallet batch
        end
        E->>T: Reconcile leg outcomes
        alt Verified terminal resolution
            E->>P: Commit resolution, accounting, and reservation release
            P-->>E: Commit success
            E->>M: Release in-memory reservation
        else Pending or ambiguous exposure
            E->>P: Record execution progress
            Note over E,M: Reservation remains active for reconciliation
        end
    else Creation fails
        E->>T: Roll back new cycle
        E->>M: Roll back new reservation
    end
```

The diagram describes the normal runtime-owned path. The repository independently validates allocation and ownership before committing creation. If durable creation may have committed, rollback leaves the hold in place and the runtime reports unresolved exposure. Before release, the persistent manager reads committed settlement evidence from SQLite. Recovery can commit a wallet batch before final resolution so a retry can replay the result safely. Risk uses daily snapshots and idempotent events. A failed settlement retains earlier wallet commits and rolls back speculative risk accounting. [Persistence](../apps/market-engine/src/persistence/execution-persistence-repository.ts) · [Risk](../apps/market-engine/src/risk/risk-manager.ts)

## SQLite and restart behavior

| Boundary | Stored state and behavior |
| --- | --- |
| Migration metadata | `schema_migrations` and application identity. Migration v1 creates paper state, v2 adds wallet baseline tables, v3 adds scanner hourly statistics, and v4 adds finalized session reports. Phase 6.7 reuses the v1 capital configuration table. |
| Execution | `execution_cycles`, `execution_legs`, `execution_context`, `paper_recoveries`, and `paper_trades` retain identities, fills, flags, and outcomes. |
| Wallet | `wallet_transactions` records ordered idempotent batches. `wallet_balances` stores the latest balances for ledger-touched keys. `wallet_initial_baseline` and `wallet_initial_baseline_balances` retain original inventory, including untouched keys. |
| Capital | `capital_reservations` retains active and released records. `capital_configuration` stores the singleton allocation settings with exact decimal text values and ceiling provenance. |
| Risk and runtime schema | `risk_daily_state` and `risk_accounting_events` persist accounting. The existing `runtime_state` singleton records an armed run, a confirmed stop, or an emergency latch. The runtime and tracker own the remaining transient lifecycle state. |
| Scanner history | `scanner_hourly_statistics` stores one aggregate per sampled UTC hour on the existing writer connection. Upserts and retention pruning share a transaction. Stop flushes dirty hours after the existing shutdown checks. Statistics write failures are reported in the summary and leave dirty hours queued for retry, subject to the 168-hour bound. |
| Session research | `scanner_session_statistics` retains the latest 12 finalized reports. The active session uses bounded memory. Final reports and pruning share the diagnostic batch transaction and carry no authority over admission or accounting. |

`EngineDatabase` owns transactional migrations, integrity and foreign-key checks, path identity, and an exclusive writer lock. The marker records the local host, PID and token. Explicit recovery checks the owner on the original local host, uses an OS-backed SQLite guard to serialize recovery commands, and removes only the verified stale marker. The separate SQLite guard stays in place and contains no application tables. File-backed engine connections request WAL mode and FULL synchronous commits. The repository validates financial relationships and rejects further writes on the same session after a transaction error. Database amounts use decimal text. [Schema and database](../apps/market-engine/src/persistence/database.ts) · [Repository](../apps/market-engine/src/persistence/execution-persistence-repository.ts)

Startup loads the durable execution snapshot and capital settings, checks startup constraints, and restores reservations against those settings. An older buy-side-only reservation uses the conservative two-venue bound computed from its saved context. Its stored amount is preserved. Startup verifies the baseline against first ledger movements, restores wallet history and risk state, restores cycles, and hydrates the executor. Interrupted active cycles become unresolved. Hydration restores the full remaining quantity for untouched pending legs, including legacy active rows initialized with a zero residual. Persistent sessions retain execution fingerprints throughout operation and across restarts. Legacy resolution, release flags, and any required initial capital settings commit together where applicable. A hydration or persistence failure blocks financial mutations and preserves diagnostics. A fully hydrated unresolved cycle in a healthy session can reconcile before normal startup. [Runtime](../apps/market-engine/src/runtime/market-engine-runtime.ts) · [Tracker hydration](../apps/market-engine/src/runtime/execution-tracker.ts)

An offline onboarding CLI validates legacy wallet history on a scratch copy. Its approval digest includes the canonical database path, reviewed bytes, normalized candidate inventory, and capital inputs. Apply rechecks the source under writer locking, creates a verified backup, and runs migration and baseline insertion in one transaction. It refuses journal sidecars and preserves existing financial rows. The API establishes viable capital settings independently. [Onboarding workflow](../apps/market-engine/src/persistence/legacy-wallet-baseline-onboarding.ts) · [Operator commands](LEGACY_ARBITRAGE_REFERENCE.md#onboard-a-populated-legacy-paper-database)

Capital startup precedence depends on the stored state. A pristine database uses explicit settings or the active global default equal to the startup ceiling with no venue allocations. A saved configuration supplies active limits and compares any explicitly supplied global/venue values against the saved values. The current startup ceiling still applies. A legacy database without settings and with active reservations requires an explicit global limit and allocations that cover every exposed venue. Wallet inventory cannot be used to invent allocations. [Runtime](../apps/market-engine/src/runtime/market-engine-runtime.ts) · [Capital configuration](LEGACY_ARBITRAGE_REFERENCE.md#risk--capital-protection)

## API, dashboard, and lifecycle

| Operation | Interface |
| --- | --- |
| Service and engine state | `GET /health`, `GET /status` |
| Markets and analysis | `GET /markets`, `GET /orderbooks`, `GET /arbitrage` |
| Paper finance | `GET /portfolio` includes paper trades, `GET /risk`, `GET /capital` |
| Paper controls | `POST /control/start`, `POST /control/stop`, `POST /control/emergency-stop`, `POST /control/reset-emergency-stop`, `POST /capital` |

Fastify defaults to `127.0.0.1:3001` and restricts configured hosts to IPv4 or IPv6 loopback. It exposes local control routes without an application authentication layer. Vite maps `/api` to the default API address. The dashboard API client decodes the eight read resources independently. The shared shell shows the control response immediately and then refreshes, in addition to polling roughly every 15 seconds. It exposes Start, Stop, Emergency stop and a separately gated reset, with pending execution counts and latch diagnostics. The Paper Trading page reads wallet and trade data, and capital configuration writes are an API operation. [Server config](../apps/market-engine/src/api/server-config.ts) · [Routes](../apps/market-engine/src/api/app.ts) · [Dashboard shell](../apps/dashboard/src/components/shell.tsx)

The optional lightweight dashboard profile keeps status and order books shared and loads the active page's remaining resources. A route change aborts the in-flight refresh. The OPS-02 observer explicitly selects all eight resources. The local API's optional market allowlist narrows feed enrollment and on-demand scans through the runtime's existing symbol selection. Metadata refresh still follows the standard venue catalogue path. [Dashboard client](../apps/dashboard/src/api.ts) · [API startup](../apps/market-engine/src/api/server-runtime.ts)

The Paper Execution Monitor uses `GET /status?view=paper-execution` as its only refresh request in either polling profile. The projection exposes the normal lifecycle-control flags, the selected trial pair or ordinary BTC/USDT books on Binance and Bybit, the profile's funded direction, the capital manager's current venue allocations, the latest automation candidate and scan, up to six execution summaries and six active holds, and the most recent finalized settlement report. The read uses in-memory state and avoids scans, SQL queries, and full execution-history payloads. Scanner-derived recheck slippage is the difference between the original and delayed gross estimates. CPU time is cumulative and SQLite status reports existing write blocks and storage availability. [Monitor](../apps/dashboard/src/pages/PaperExecutionMonitor.tsx) · [Runtime projection](../apps/market-engine/src/runtime/market-engine-runtime.ts)

Market Economics observes the coordinator's existing discovery and recheck scans through `onQuote`. It reuses the scanner's depth, fees and signed P&L after trading-rule validation. The monitor preallocates one slot per ordered route, with two for the operator scope and up to six in the offline scope. Each slot is keyed by symbol, buy venue and sell venue. It holds the latest evaluation and at most one quote. One best funded estimate is kept separately. Funding reflects the actual wallet and active holds at evaluation. Freshness reflects both original book timestamps and current book and rule state. Recheck updates only the evaluated routes. Stop retains observations for capture, and Start resets them. Status uses the existing cadence and adds no scans or SQLite writes. [Economics projection](../apps/market-engine/src/runtime/paper-market-economics.ts) · [Offline verification](TESTING_AND_ACCEPTANCE.md#multi-exchange-phase-3-offline-okx)

Full status and lifecycle responses declare `markets.metadata.configuredVenues`. The dashboard requires a valid metadata status row for each configured venue. PAPER-03 declares Binance and Bybit, and the ordinary core profile also declares OKX. The legacy full-status decoder requires the three core rows when the scope is absent. The executor continues to validate market rules at admission. [Dashboard decoder](../apps/dashboard/src/api.ts)

The Windows on-demand launcher serves the dashboard assets and `/api` from one Fastify listener at `127.0.0.1:5173`. Ordinary launches build into checkout scratch. PAPER-03 preparation validates a complete checkout-local bundle and publishes it by atomically replacing its receipt. A failed receipt rename preserves the staged build for an explicit prepare command. PAPER-03 launch and reopen verify the receipt and its inputs and assets under the checkout lock before opening the paper ledger. The API entry point waits for explicit Start in both the launcher and manual development modes. Idle scan requests return an empty result without evaluating books. The checkout lock excludes concurrent interactive APIs, standalone scanners, bounded paper-capture sessions and PAPER-03 dashboard preparation. The database writer marker and the armed-state latch independently guard paper recovery. [Launcher](../scripts/Start-Arbix.ps1) · [PAPER-03 runbook](PAPER_03_OPERATOR_RUN.md) · [Publication verification](TESTING_AND_ACCEPTANCE.md#windows-paper-03-dashboard-receipt-publication)

`ARBIX_READ_ONLY_PREVIEW=1` configures the same runtime for a separate preview with an explicit file-backed database. A preview cannot enable a PAPER-03 profile. The local launcher uses the same verified prebuild without a reference mark. The runtime blocks Start before it arms the ledger, discovers markets or creates adapters, and skips construction of the coordinator. The Start route returns HTTP 409 with the reason. Full and scoped status expose `readOnlyPreview` and `canStart=false` for the shared dashboard controls. Stop and Emergency stop use the existing lifecycle and durable latch. [Startup config](../apps/market-engine/src/api/server-runtime.ts) · [Runtime guard](../apps/market-engine/src/runtime/market-engine-runtime.ts) · [Verification](TESTING_AND_ACCEPTANCE.md#strict-read-only-preview)

The PAPER-03 profile captures one immutable BTC/USDT or ETH/USDT scope at API launch. Startup and refresh read only the Binance and Bybit catalogues and accept only the selected symbol. A successful catalogue read that omits the enrolled pair invalidates its rules immediately. A failed read uses the existing metadata expiry policy. Start checks the shared quantity grid, fee-inclusive reference holds and balances before opening one connection at each venue. Scoped scanning, coordinator watches, final market resolution, and status use the same symbol and venues. The coordinator filters out-of-scope candidates before ranking and keeps one delayed recheck with its one-second deadline. Reopen with a different pair fails the persisted baseline check. [Trial profile](../apps/market-engine/src/ops/paper03-profile.ts) · [Runtime](../apps/market-engine/src/runtime/market-engine-runtime.ts)

The grid helper accepts the enrolled venues' lot rules, including their market-specific steps and bounds. The trial picks a shared size funded in at least one direction without changing the baseline. Its scoped status carries a reference-price inventory calculation for bidirectional funding, separate from the exposure cap and live quote checks. [Shared grid](../apps/market-engine/src/ops/paper-research-sizes.ts) · [Trial sizing](../apps/market-engine/src/ops/paper03-profile.ts)

The bidirectional Binance–Bybit profile derives its symmetric seed from the protected trial ceiling and captured mark. It selects up to three shared lot sizes within legal, wallet and exposure bounds before opening the original two adapters. A single event-driven scan compares both directions across those sizes using shared sorted depth. One candidate goes through the existing delayed recheck at its original route and size. Scoped telemetry retains one current observation per route and one best funded estimate. [Trial profile](../apps/market-engine/src/ops/paper03-profile.ts) · [Verification](TESTING_AND_ACCEPTANCE.md#received-asset-fees-and-bidirectional-paper-03)

The interactive API parses fee configuration once at launch. An immutable lookup by venue and pair serves reference sizing, scans and guarded execution. Market Economics reads the scanner's fee amounts and asset debits. The execution context persists the admitted buy and sell fee rows using the existing JSON column. Hydration checks the saved route and cumulative leg fees, and reconciliation and recovery use the saved rows. The read-only monitor returns the two scoped fee rows in its existing status response. [Fee configuration](SPOT_FEE_CONFIGURATION.md) · [Safety invariants](SAFETY_INVARIANTS.md)

For the opt-in profile, scanner and executor share one Decimal fee and depth calculation. The wallet debits gross quote with a base-denominated buy fee and credits the base net of that fee. Sell fills debit the configured base amount and credit quote net of any quote fee. The executor stores the fee model version in the existing execution context. Rounded fees accrue cumulatively and deltas are committed with each wallet batch. A matched pair expenses the base fee in inventory and in quote-equivalent P&L. For unmatched fills, recovery and hydration agree on net outstanding base after the attributable fee. A remainder below the venue minimum or off its lot grid remains reserved. [Shared fees](../apps/market-engine/src/config/trading-fees.ts) · [Guarded executor](../apps/market-engine/src/portfolio/paper-trade-executor.ts)

Phase 3 uses an explicit in-process profile for one BTC/USDT or ETH/USDT symbol. A three-venue instance requires supplied fixture discovery and adapters at construction, and the operator environment still exposes only the two-venue profile. The OKX normalizer accepts a live SPOT instrument's base minimum and lot step and its price tick. A reviewed instrument-specific record must supply the market minimum in the quote currency and identify the asset for any reported market size cap. The runtime rejects expired evidence after five minutes even if a catalogue refresh repeats it. The shared fee config identifies the OKX estimate by venue, rate, USDT denomination, source and version. Missing fees or rules exclude the affected routes. [OKX normalization](../apps/market-engine/src/market/okx-spot-rules.ts) · [Shared fees](../apps/market-engine/src/config/trading-fees.ts)

The public BTC/USDT check confirmed that OKX publishes `maxMktSz` in USDT and `maxMktAmt` in USD. The first is the field supported by the offline normalizer. The latter has no separate validator. The quote-minimum evidence required for admission remains missing. OKX's published default buy fee is in the received base asset, with optional quote payment. The repository's USDT fee continues to be a paper assumption. [Public metadata verification](TESTING_AND_ACCEPTANCE.md#phase-3-okx-btcusdt-public-metadata-verification)

The offline profile checks explicit venue-local seed balances against the 40 USDT marked inventory ceiling and uses the same protected cap for reservations. It chooses a common lot grid and one comparable quantity for enrolled venues. An OKX route must pass reference funding before its fixture adapter is enrolled. The runtime may proceed with a funded Binance–Bybit scope inside the offline fixture, while unobserved OKX routes remain unavailable. Admission checks inventory, fees, capital and risk before ranking and repeats those checks at delayed recheck. The existing repository stores OKX legs, wallet debits, fees, reservations and settlements using its existing schema. [Profile and funding](../apps/market-engine/src/ops/paper03-profile.ts) · [Fixture evidence](TESTING_AND_ACCEPTANCE.md#multi-exchange-phase-3-offline-okx)

The `paper:validate` research CLI uses the normal runtime in a dedicated process with Binance and Bybit public BTC/USDT enrolment and an isolated file-backed SQLite store. It samples changed books for a bounded window and offers a fresh quote to the runtime-owned executor after a delay and a funding check. It reloads the ledger after shutdown to verify settled outcomes and keeps quote estimates distinct from wallet movements. [Research runner](../apps/market-engine/src/ops/paper-validation-cli.ts) · [Operator usage](LEGACY_ARBITRAGE_REFERENCE.md#validate-btcusdt-with-a-short-paper-capture)

`paper:research` reuses that runner with an immutable four-slot UTC plan. The capture lock covers both BTC research entry points in the checkout. The three sizes share sorted depth and the observation clock. A separate study ledger preserves balances and risk across windows, and each restart compares the wallet and ledger counts with the last completed receipt. The hourly report verifies its chronological capture hashes and includes only completed windows in financial totals. [Study workflow](LEGACY_ARBITRAGE_REFERENCE.md#prof-02-multi-window-btcusdt-research)

The development supervisor waits for the API child to exit before replacing it. It requests shutdown by closing the IPC channel so the child runs the normal drain and database close on Windows. Reloaded development workers wait for an explicit Start. A startup failure to acquire persistence is exposed separately from an emergency latch. The blocked diagnostic session cannot act as the database writer.

`ExecutionTracker` governs `STOPPED`, `STARTING`, `RUNNING`, `STOPPING`, and `ERROR`. Startup commits the armed marker before admission opens. Graceful stop denies new cycles, aborts in-flight discovery, drains pending execution for up to 30 seconds by default and waits for feed closure. Emergency stop immediately blocks admission, classifies unfinished cycles as unresolved, and begins feed teardown without waiting for the execution drain. An expired drain invokes the same latch. Feed closure escalates from close to termination, with a runtime-level adapter deadline of eight seconds by default. [Tracker](../apps/market-engine/src/runtime/execution-tracker.ts) · [Runtime](../apps/market-engine/src/runtime/market-engine-runtime.ts) · [WebSocket shutdown](../apps/market-engine/src/adapters/websocket-shutdown.ts)

A file-backed emergency latch or a previous armed run without a confirmed stop blocks startup. A reset checks hydration, repository health, settled cycles, released reservations and confirmed adapter closure. It commits a stopped marker before clearing the latch and leaves the engine stopped for an explicit Start. Duplicate process signals share a single stop and close. The process exits nonzero for unresolved shutdown, an active latch, or failed teardown. [Runtime control state](../apps/market-engine/src/persistence/execution-persistence-repository.ts) · [Server shutdown](../apps/market-engine/src/api/server-shutdown.ts)

## Binance trading terminal foundation

The Binance workspace uses the shared desktop sidebar, mobile navigation and header. The Spot profile supplies topbar lifecycle controls through the terminal projection. A single page map drives React routes, sidebar links and dashboard serving. Home and Positions use `/` and `/positions`. The demo runs through the same server and rejects direct lifecycle controls. The former Vite preview modes on 5174 and 5175 were retired. [Operator preview](../README.md#trading-terminal-fixture-preview)

### Terminal activity and market charts

Home reads cached UTC-day statistics from durable Spot sell receipts. Closed positions count once on the final fill day. Each sell fill realizes only the fee-net proceeds and cost basis attributed to that slice. The report reuses the settlement formula and invalidates its cache after a committed sell or when the UTC date changes. A forward-only Spot migration adds one partial index. Existing fill and balance rows stay intact. Open exposure shares the valuation pass. [Spot ledger](../apps/market-engine/src/spot/spot-paper-ledger.ts)

The selected chart request shares the terminal HTTP route. Eight intervals use up to 90 public Binance OHLCV candles, an eight-series cache, and one in-flight request chain. The BTCUSDT and ETHUSDT Futures charts can read a separate public mark snapshot after the candles. Executable Futures prices and account data remain unavailable. This path requires an explicitly running Spot session. Read-only and stopped profiles can return available in-memory history or an unavailable state without new exchange calls. Stop aborts and drains the request. Position entry, stop and target come from the ledger and recent exit markers from fills. This adds no WebSockets, workers, automatic exchange polling or monitoring writes. [Binance candle reader](../apps/market-engine/src/market/binance-chart-data.ts) · [Terminal acceptance](TESTING_AND_ACCEPTANCE.md#binance-terminal-activity-charts-and-product-cleanup)

#### Offline Binance instrument catalogue

The read-only `GET /api/terminal/catalogue` serves 25 rows per page. Use `q`, `product=all|spot|usdm`, `eligibility=all|eligible|rejected` and a one-based `page`. The catalogue normalizes and sorts once at launch. A query scans the loaded records and returns only the requested page. The Markets page fetches on navigation, search, filter and page changes.

Set `ARBIX_BINANCE_CATALOGUE_PATH` to an offline JSON file up to 16 MiB. The launcher reads it once, and the operator can reload a reviewed replacement from the same path. A rejected replacement preserves the last accepted snapshot and its original expiry. Without the setting, the fixture profile serves demo entries and the paper profile reports unavailable. A missing or unusable configured file is unavailable. Either product capture can be absent on initial load. The file shape below uses placeholders for supplied data.

```text
{
  "spot": { "observedAt": <UTC capture epoch ms>, "exchangeInfo": <Spot exchangeInfo JSON> },
  "usdm": { "observedAt": <UTC capture epoch ms>, "exchangeInfo": <USDⓈ-M exchangeInfo JSON> },
  "evidence": {
    "binance:spot:SYMBOL": {
      "fee": { "source": <reviewed source label>, "buyTaker": <decimal fraction string>, "sellTaker": <decimal fraction string> },
      "liquidity": {
        "observedAt": <UTC sample epoch ms>,
        "sampledNotional": <smaller sampled executable notional across both sides, in the quote asset, as a string>,
        "minimumNotional": <reviewed threshold, same quote asset, as a string>
      },
      "resourceAllowed": <reviewed boolean>
    }
  }
}
```

Use the native symbol in the key, including non-USDT quotes and delivery suffixes. Spot rules use market-applicability flags. USDⓈ-M uses its own `MIN_NOTIONAL.notional` field. Both use price and lot filters for the price and quantity grids. Missing or ambiguous rules fail closed. Cached rule observations and liquidity samples expire after five minutes. Fee and resource decisions require explicit evidence per instrument. The catalogue does not collect data, enroll subscriptions or participate in financial admission. [Binance Spot filters](https://developers.binance.com/en/docs/products/spot/filters) · [Binance USDⓈ-M Exchange Information](https://developers.binance.com/en/docs/catalog/core-trading-derivatives-trading-usd-s-m-futures/api/rest-api/market-data#exchange-information)

#### Phase 3 market intelligence

`GET /api/terminal/catalogue` can attach cached ticker summaries to each page. **Refresh market overview** adds `refresh=1` and can request one product-wide 24-hour ticker per selected product. It filters responses against the supplied offline catalogue, with no fixed symbol list. A saved catalogue and explicit `ARBIX_MARKET_INTELLIGENCE_PUBLIC=1` are required for public requests. Read-only preview keeps them disabled. Ticker attempts are spaced by at least 60 seconds per product, with two-minute freshness and a 4 MiB response limit. A fresh response can be marked LIVE and subsequent reuse is CACHED. A demo catalogue produces DEMO observations. [Binance Spot REST market data](https://developers.binance.com/en/docs/catalog/core-trading-spot-trading/api/rest-api/market) · [Binance USDⓈ-M REST market data](https://developers.binance.com/en/docs/catalog/core-trading-derivatives-trading-usd-s-m-futures/api/rest-api/market-data)

`GET /api/terminal/intelligence?id=binance:spot:SOLUSDT&interval=1h` accepts a product-qualified catalogue ID and one of the eight chart intervals. It reuses the existing eight-series, 90-candle cache and the chart renderer. The timeframe grid uses UTC, Monday week starts and calendar months. The forming bar is available for display, while movement and root-mean-square close-to-close return use contiguous closed bars. Gaps suppress those features. The detail contract carries source, observation timestamp, freshness and schema version independently of stage or execution.

Depth reuses the owning Spot adapter's existing book when one is available. Detailed REST depth uses up to 20 levels and an eight-snapshot cache. Active Spot inventory takes priority in a two-instrument depth budget. Untracked Futures detail can use the public REST snapshot and stays separate from Spot identity and state. Only the selected instrument requests detailed data. Market overview and detail coalesce identical in-flight work and serialize their public request chains. There are no Phase 3 WebSockets, feed enrollments, workers, or polling timers. New public reads yield when available RAM is below 1.5 GiB.

Book spread uses the mid as the bps denominator. Depth sums visible base quantities and imbalance is the signed depth difference divided by the total. Slippage compares modeled VWAP with the corresponding best quote for the displayed sample size. Stale, invalid or insufficient depth cannot produce a fill estimate for that side. The sample uses configured minimum lot quantities and serves diagnostics only. Broad screening displays a spread when ticker data includes both top prices. Volatility and full depth metrics are computed for selected detail and never drive admission in this phase. [Verification](TESTING_AND_ACCEPTANCE.md#phase-3-binance-market-intelligence)

#### Phase 4 technical indicators

Indicators are a read-only field on the existing market intelligence series and terminal chart objects. They carry the input source, observation time, last closed candle timestamp, sample count, periods and expiration. Markets exposes SMA and EMA period controls. Chart queries accept `sma`, `ema`, `atr`, `rsi` and `volume` as integer periods from 2 to 88. Default periods are 20, 20, 14, 14 and 20 respectively.

| Indicator | Definition and minimum history |
| --- | --- |
| SMA | Arithmetic mean of the last N closes. Requires N closed bars. |
| EMA | Seed with the first N-bar SMA in the bounded window. Apply `2 / (N + 1)` to newer closes. Requires N closed bars. |
| ATR | True range is the maximum of high minus low, absolute high minus prior close, and absolute low minus prior close. Seed with N true ranges and apply Wilder smoothing. Requires N + 1 closed bars. |
| RSI | Seed average gains and losses from N close changes, then apply Wilder smoothing. Requires N + 1 closed bars. Flat prices give 50, only gains give 100, and only losses give 0. |
| Volume baseline and relative volume | Mean of the N closed bars preceding the latest close, then latest closed volume divided by that mean. Requires N + 1 closed bars. A zero baseline leaves the ratio unavailable. |

Use at most the existing 90-bar window. UTC continuity covers the week and calendar-month boundaries as well as fixed intervals. A bar is eligible only if its close precedes the observation time. Public snapshots use request start as a conservative cutoff because a response can outlast the candle it captured. A cached forming bar cannot become final without a new snapshot. A gap, an invalid sequence or a stale observation clears indicator values. With valid but short history, each indicator remains unavailable until it reaches its own warm-up. Values use Decimal arithmetic with 12 significant digits at output.

The existing candle cache remains scoped by product, symbol and timeframe. Window validation and indicator calculations are reused by cached candle-array identity and period selection. An explicit chart read after rollover can refresh the snapshot even inside the 30-second cache lifetime. The chart also expires values locally at the next close or the 30-second limit, without polling. No indicator participates in execution, strategy selection or admission. [Verification](TESTING_AND_ACCEPTANCE.md#phase-4-technical-indicator-foundation)

#### Phase 5 market regime detection

The existing market detail endpoint returns a versioned `regime` with the product-qualified ID, timeframe, observation and last closed candle timestamps, expiration, source, classification, confirmed direction, reason and evidence. The cached Phase 4 EMA pass supplies both current and previous EMA plus the latest closed price. A regime needs `max(SMA, EMA + 1, ATR + 1, volume + 1)` contiguous closed candles and a nonzero volume baseline. Missing, invalid, stale or insufficient evidence yields `UNKNOWN` without numeric evidence. No forming candle participates.

| Setting | Default | Evidence |
| --- | --- | --- |
| `trendGapBps` | 15 bps | `(EMA − SMA) / closed price × 10,000` |
| `trendSlopeBps` | 4 bps | `(EMA − previous EMA) / previous EMA × 10,000` |
| `highAtrBps` | 250 bps | Wilder ATR divided by closed price, in bps |
| `lowAtrBps` | 60 bps | Wilder ATR divided by closed price, in bps |
| `minRelativeVolume` | 0.8× | Latest closed volume divided by the preceding closed-volume average |

Threshold comparisons are inclusive. High ATR takes precedence and retains any confirmed bullish or bearish direction as separate evidence. A trend requires both signed gap and signed slope to reach their bounds in the same direction and relative volume to meet its threshold. Without a confirmed trend, ATR at or below the low bound yields `LOW_VOLATILITY`, and the remaining valid cases yield `SIDEWAYS`. The API accepts up to six decimal places, bps values up to 10,000 and relative volume up to 100. Values must be positive except that the low ATR bound may be zero. The low bound must be below the high bound.

Markets offers a higher-timeframe selector and threshold inputs on selected detail. The optional `context` query compares two frames for the same instrument using existing cached candles or deterministic preview fixtures. It never fetches a second timeframe. Opposite confirmed directions are flagged as conflicting, neutral evidence produces a mixed comparison, and inadequate inputs leave context unavailable. The primary regime is independent of that comparison. The overview holds at most eight latest selected evaluations, and visible results expire locally without polling. No financial writes, feed enrollment, strategy selection or order admission use this projection. [Verification](TESTING_AND_ACCEPTANCE.md#phase-5-market-regime-detection)

#### Phase 6A SMC market structure

The market detail endpoint includes a versioned `structure` projection for the selected product-qualified instrument and timeframe. It reuses the contiguous closed bars already validated for indicators. Settings `swingLeft`, `swingRight` and `breakCloses` each accept integers from 1 to 5 and default to 2. A high must strictly exceed all neighboring highs and a low must be strictly below all neighboring lows. Equal extrema produce no swing in that window. A swing records the pivot bar's open time and becomes available one millisecond after the final right-hand bar's inclusive close timestamp.

A break starts when a close crosses strictly beyond the latest confirmed swing for that direction. Another close at or inside the level clears an unfinished attempt. Confirmation requires the configured run of consecutive closes beyond the level. The event records the first breaking close epoch, its price, the referenced swing and the final confirmation epoch. A newer swing replaces the reference for its direction, a confirmed break consumes the level, and an unbroken reference expires after 24 closed bars. A break that reverses the prior confirmed direction within 16 bars is CHOCH. A continuation or a first break is BOS. Only confirmed breaks change the reported direction. Direction returns to undetermined when no confirmed break remains within that interval.

The calculation evaluates candles in order, processing breaks before admitting swings newly confirmed on the same close. The first `swingLeft + swingRight + 24 + 16` bars of each window are warm-up for BOS and CHOCH labels. This gives each published label its full reference and direction history. The left edge of a rolling window can remove an event whose context has aged out; retained accurate source bars keep their published event and confirmation times and classification. A different configuration or corrected exchange candle is a different input projection. Demo OHLCV is anchored to UTC slots so the preview's candle history is also stable across rollover.

Missing, discontinuous, invalid or stale candles provide no structure events. Short history can still show confirmed swings. The projection reuses the existing 90-candle limit and caches the last settings result per parsed candle window. Markets shows recent confirmation timestamps and pending counts, and the chart places up to 24 confirmed markers at their original event candles. Source, freshness and expiry are explicit. The dashboard clears expired evidence locally without polling. There are no new subscriptions, writes or execution consumers. [Verification](TESTING_AND_ACCEPTANCE.md#phase-6a-smc-market-structure-foundation)

#### Phase 6B liquidity sweeps

The same causal pass evaluates a closed candle against the latest active confirmed swing on either side, before admitting pivots newly confirmed on that close. An upper sweep needs `high > swing high` and `close < swing high`. A lower sweep needs `low < swing low` and `close > swing low`. A touch or close exactly on the level does not qualify. The swing's confirmation time must be at or before the sweep candle opens. Confirmed breaks consume their references as before. A sweep leaves the reference and structural direction in place, so another closed candle may sweep the same active level.

`sweepMinBps` defaults to zero, which still requires strictly positive penetration. The configurable minimum is inclusive and the API accepts values from 0 to 10,000 bps. Penetration is the absolute distance from the wick to the level and bps is that distance divided by the level times 10,000. Optional `sweepMinVolumeRatio` accepts positive values up to 100 and defaults to disabled. Both settings accept up to six decimal places. The volume baseline uses up to 20 preceding closed candles, starting no earlier than the referenced pivot candle, and excludes the sweep candle. This keeps the evidence stable while the reference remains supported by the rolling window.

The projection adds the original event candle open, the close-confirmation epoch, the swept swing, wick and close prices, penetration, and volume evidence. A qualifying candle below a configured minimum is rejected. A qualifying candle with missing relative-volume evidence because the configured gate sees a zero baseline is provisional. Newer candles cannot upgrade that historical candidate. Confirmed sweeps alone receive chart markers. The chart keeps its newest 16 confirmed sweep markers and the panel shows recent confirmations and candidate reasons with the selected timeframe's existing source and expiry. Forming, stale, missing and invalid data yield no new sweep evidence. The projection creates no new feed, polling, persistence or trading consumer. [Verification](TESTING_AND_ACCEPTANCE.md#phase-6b-smc-liquidity-sweep-detection)

#### Phase 6C complete SMC foundation

The existing market detail response groups swings, confirmed and pending breaks, sweeps and zones under the product-qualified `MarketStructure` contract. The zone pass shares the validated 90-candle window and consumes confirmed structure and sweep events in order. Each zone has stable frame-local identity, original event and confirmation times, immutable price bounds and separate lifecycle timestamps. Consumers scope identity by instrument, timeframe and settings.

| Projection | Detection and availability |
| --- | --- |
| Bullish and bearish fair value gaps | On the third close, a bullish middle candle must separate the first high and third low with a strict gap. A bearish middle candle must separate the third high and first low. Wick bounds define the gap. Width divided by the lower bound must reach `minGapBps / 10,000`. |
| Bullish and bearish order blocks | A confirmed BOS or CHOCH authorizes the most recent opposite-body candle within `blockLookback` bars before the first breaking close. The candle must open at or after the broken swing's confirmation. Its full wick range becomes available at the break's confirmation. Distinct swing intervals keep the same source candle from producing duplicate blocks. |
| Equal highs/lows and liquidity zones | Consecutive same-side confirmed swings pair if their confirmations are at most `swingPairBars` apart and the price difference relative to the lower swing price is at or below `equalSwingBps`. The first match in an uninterrupted run creates one pool with both swings as evidence. Later matching pairs in the run are suppressed. A warm-up of twice the pair lookback plus the left and right swing windows supplies stable evidence at the rolling cache boundary. |
| Premium, discount and equilibrium | The latest confirmed high and low must come from different pivot candles, arrive within `swingPairBars` of each other and form a positive range. Midpoint plus or minus `equilibriumBps / 10,000` times range width defines the inclusive equilibrium band. Below is discount and above is premium. The current range is replaced as newer anchors confirm, and ends on an outside close or expiry. |

Settings are bounded integers. Defaults are 0 bps minimum FVG, 5-bar block lookback, 10 bps equal-swing tolerance, 20-bar swing-pair lookback, 500 bps equilibrium half-width relative to range width, and 24-bar zone lifetime. Markets exposes these settings through the existing detail request.

Lifecycle checks start on the closed candle after zone confirmation. On the first close beyond the configured lifetime, the zone expires before any further tests. A close strictly beyond the far boundary invalidates it before mitigation. Order blocks and gaps mitigate on the first inclusive range touch. Liquidity zones require a confirmed sweep referencing the second swing and crossing the pool's outer edge. A mitigated zone may later invalidate or expire, retaining its first mitigation time. Dealing bands are descriptive and carry range validity rather than mitigation.

The existing optional `context` query evaluates a strictly higher timeframe independently from same-product cached candles or demo fixtures. Each frame keeps its source, observation time and expiry. The chart's local visibility toggles cover swings and breaks, sweeps, each zone type, dealing bands and higher-timeframe zones. Active and mitigated bands start at confirmation. Recent terminated zones and their evidence remain in the panel while the supporting window is available. Stale, missing and invalid snapshots yield no zone evidence. The projection makes no network requests, persistence writes or execution decisions. [Verification](TESTING_AND_ACCEPTANCE.md#phase-6c-complete-smc-foundation)

The Binance workspace uses `GET /api/terminal` for fixture or Spot paper data. Instrument IDs carry product scope, for example `binance:spot:BTCUSDT` and `binance:usdm:BTCUSDT`. The projection keeps separate account fields. Missing marks make affected totals unavailable and stale marks keep their quality flag. Fixture rows and overlays represent display and accounting scenarios.

The fixture endpoint computes and caches one frame on request. Each visible terminal view requests one snapshot per interval after its previous response. Position pages contain up to 30 rows, with only a 12-row window mounted. The selected chart loads on the same channel and stays in view memory until selection changes. The projection has no monitoring writes, persistent response history or per-position timers. The fixture has 100 positions. Future admission capacity must come from capital, risk and instrument limits, margin, correlated exposure and measured processing capacity.

The Futures Risk and Leverage Manager remains a pure evaluator. The paper runtime calls it for the actual executable quantity, checks margin and fees against available capital, and commits the leverage decision with the fill and SL/TP. It defaults to NORMAL and selects the lowest eligible leverage. MEDIUM and HIGH require progressively stronger evidence. HIGH needs an unexpired approval scoped to instrument, strategy and policy version. Fresh data, net-of-cost evidence, executable liquidity, funding, drawdown, gross and correlated exposure, stressed loss, margin and liquidation buffers gate the outcome. [Policy evaluator](../apps/market-engine/src/risk/futures-risk-and-leverage-manager.ts) · [Task 1 verification](TESTING_AND_ACCEPTANCE.md#consolidated-task-1-binance-futures-paper-and-portfolio-risk)

### Consolidated Task 1 Futures paper and portfolio risk

Spot and Futures run through the canonical local API with independently authorized Starts and automation settings. A shared Stop or Emergency Stop aborts both products' feeds. Futures keeps an application-ID-specific SQLite file and retains isolated collateral, position, SL/TP and leverage decision in the same transaction as the opening IOC receipt. A protected intent can consume available depth once. Partial exits preserve the remaining quantity and isolated collateral. Durable order-book update keys prevent spending the same visible depth twice when reducing. No private exchange data enters the simulator.

The Futures sampler serializes bounded public depth and mark reads and periodically refreshes exchange rules. Oldest protected positions get priority over new candidates. A current chart and market detail can reuse sampled mark or depth. Configured fee and maintenance bracket evidence supplies the estimates the public instrument catalogue cannot establish. Position accounting uses the reviewed single maintenance rate within that bracket with a reserve for closing costs. Mark triggers SL, TP and liquidation. Fills use the correct opposite executable side, and the isolated loss debit is bounded to the affected collateral and closing reserve. Due funding uses settled public rate and mark receipts in expected schedule order before exposure is reduced. Unknown funding, stale data or unsellable residuals retain reservations and require reconciliation. On reopen, receipt quantities, accounting totals, reservations and protection must reconcile before recovery. [Market data endpoints](https://developers.binance.com/en/docs/catalog/core-trading-derivatives-trading-usd-s-m-futures/api/rest-api/market-data) · [Futures paper procedure](FUTURES_PAPER_RUNBOOK.md)

Spot and Futures use distinct wallets. Startup enforces the sum of their approved budgets within the USD 50 hard cap or a lower operator ceiling. The aggregate guard adds gross product exposure and treats every position as correlated. The shared configured loss allowance subtracts observed drawdown and outstanding stressed exit losses. Both products deny new risk for stale peer exposure or unresolved recovery. Individual positions retain fixed durable protection. Actual price gaps can exceed modeled loss estimates, and product-level reserves never back the other product's positions.

Confirmed paper fills and funding receipts feed recent activity and UTC statistics. A bounded equity journal records actual fresh valuations at most once per 30 seconds and persists measured peaks independently for restart-safe drawdown. Its Futures ledger binds to the original Spot ledger when paired. The terminal combines product accounting and paginated positions through its existing read channel. Fixture values never become paper records. [Verification](TESTING_AND_ACCEPTANCE.md#consolidated-task-1-binance-futures-paper-and-portfolio-risk)

### Consolidated Task 2 strategy research

The Development shadow profile owns one operator-controlled research loop on the central API. After Start, it checks the selected Spot rule and liquidity scope through the existing Binance market intelligence reader. It samples up to three instruments serially and stops at the deadline or operator Stop. The shared request and chart caches retain their original budgets. Shadow replay consumes saved closed-candle and depth observations in chronological order. A resumed tape preserves positions and discards pending entries at the new session boundary. Its results feed the research views only. The profile refuses to run with paper profiles or in a Production release. [Operator procedure](RESEARCH_WORKSPACE.md#run-and-resume-shadow-research-from-the-dashboard)

Guarded BTC research is a separate Development launch profile with a distinct SQLite application ID. Its one Spot runtime reuses the approved paper executor, strategy rules, book, chart cache, portfolio gates and session controls. A cancellable public catalogue refresh precedes feed startup and eligibility is rechecked on entry. The research selector accepts only BTC/USDT breakout v1. Each fill persists the exact scoped pricing input atomically with the existing settle transaction. The entry binds the catalogue and confirmed decision. Eligible sub-grid base residue remains segregated with zero realizable value. The export is evidence for a reviewer. Approved admission continues to require its own manifest and capital ledger. [Operator procedure](TRADING_SESSION_RUNBOOK.md#supervised-btc-guarded-paper-research)

The research workspace shares the existing product-qualified catalogue and market intelligence reader. Explicit screen requests rotate the eligible universe, refresh up to two instruments, and reserve one priority slot for rotating open positions. Markets display queries can explain a signal. Only the canonical screen supplies a short-lived confirmation frame to the paper runtime. No new streams, market loops, writers or services are added. Bounded state includes 24 reusable frames, 36 recent decisions, 12 completed simulations and 1,000 reviewed news records. Home receives a small projection through the terminal status response.

Six fixed rule versions evaluate closed-candle indicators, regimes, SMC confirmation, recorded liquidity and attributed news for product-qualified Spot and Futures. Spot SELL refers to retained inventory. Futures LONG and SHORT have independent statistics. Evidence for ranking is same-instrument and same-timeframe held-out mean net P&L divided by directional realized drawdown with a 0.01 USDT denominator floor. The direction needs at least ten closed trades, positive expectancy and resolved evidence. Demo inputs and conflicting or stale evidence cannot authorize an entry. Runtime admission independently validates protection, inventory, margin, portfolio risk, capital and automation. The Spot ledger persists consumed setup times across restart. Futures research plans retain the existing durable intent and exit protection.

Replay releases candles, books, marks, funding receipts, higher-timeframe evidence and news chronologically. Missing evidence is explicit. A pending entry can use later recorded depth in the next contiguous bar, with adverse slippage and modeled fees. The simulation has a predeclared split, three chronological walk-forward windows, bounded equity points, one in-process job and cancellation. Positions that cannot close stay unresolved in the result. Recorded exercise outcomes belong to research, separate from settled paper accounting. [Operator workflow and assumptions](RESEARCH_WORKSPACE.md)

### Consolidated Task 3 on-demand trading session

The central API coordinates the configured product runtimes while keeping their SQLite ledgers and capital separate. Start requires flat healthy ledgers and risk headroom. Opted-in automation requires current reviewed strategy and catalogue scope. PREFLIGHT lets existing adapters obtain rules and fresh market observations while a shared entry gate denies fills. One session timer enforces optional elapsed time, counts only durably committed entries and schedules one bounded shared research batch at a time. Existing product admission independently checks market rules, liquidity, fees, combined exposure, available loss capacity and adaptive leverage.

Stop closes admission synchronously and uses the existing protective exit paths while DRAINING. Disconnect, unresolved drain and emergency stop durably latch admitted products and preserve exposure. Explicit recovery opens only retained positions for reduction. The dashboard reads session status through its existing terminal projection. UTC equity, P&L, closed trade counts and funding remain ledger data.

The live gate is hard locked. Binance request contracts accept a fixture transport and an opaque vault reference. A separate fixture journal commits intent IDs before any mock order submission. Terminal IOC status, actual trade quantities and independently queried protective orders determine receipt state. Spot protects net received inventory with an OCO. One-way isolated Futures uses separate quantity-scoped stop and target algo orders with reduce-only and mark triggers. An uncertain order, rejected protection, unsupported mode or incomplete teardown requires reconciliation. [Runbook and remaining acceptance](TRADING_SESSION_RUNBOOK.md)

### Consolidated Task 4 release boundaries

Home uses a dedicated fixture projection for illustrative equity and activity, and sources paper equity and activity from the durable portfolio journal. Session controls and mark freshness continue through the one terminal status read. An explicit catalogue reload verifies the local replacement against timestamp and product scope and clears prior candidate frames. It does not enroll new execution venues or move funds. The signed Binance request and account reconciliation code accepts an injected provider and dispatcher for offline verification. Private runtime connectivity and real protection acceptance remain gated.

The Windows release candidate ships the verified user interface, transpiled application graph, resolved runtime dependencies and a single foreground launcher. The launcher checks the manifest, installed Node ABI and native SQLite. An independent Production state directory owns the session guard, configuration, databases, logs and backups. The unused auto-restarting development watcher was removed. Archived venue adapters and research entry points have no active release entry. Historical evidence and shared accounting, depth and recovery functions remain in the repository. [Production procedure](PRODUCTION_RELEASE_RUNBOOK.md)

## Configuration and operational limits

### Binance Spot paper Phase 2

`ARBIX_SPOT_PAPER=1` selects the Spot profile at the API entry point. The existing checkout lock excludes the legacy runtime. The profile opens an explicit Spot SQLite file with its own application ID and migrations using the existing writer lock and durability machinery. Each simulated immediate-or-cancel fill commits its inventory, accounting and execution row together. An unfilled remainder expires in that callback. Quote fees debit cash or proceeds. Base fees reduce received inventory or add to inventory debited. Exits release cost basis in proportion to the actual base debited. The last legal full exit releases remaining basis. The Spot wallet never contains Futures or legacy balances.

Discovery reuses the Binance USDT catalogue, rule validator and metadata expiry. Explicit enrollment starts with up to two instruments with complete rules and fee configuration. A single existing adapter instance owns the shared book for each selected instrument. Book events drive hard stops, take-profit and previously recorded exit intent. A bounded one-second rolling mid window computes trend, volatility and liquidity for the strategy. True trade volume is unavailable in this profile. Strategy metadata describes all six supported families, with an experimental trend evaluator registered initially. A conditional target must clear the fee-inclusive minimum and the stressed stop must fit the loss budget. The terminal has no price-signal controls or order endpoint.

Position count is bounded by the currently enrolled instruments, one open position per instrument, legal lots, settled cash, the existing USD 50 ceiling and lower configured budget, and available RAM and event-loop capacity. Portfolio admission charges the larger of current valuation or remaining basis for each open position. UI pagination is independent of admission. The updated terminal shows current Spot paper accounting on the same bounded request channel as Phase 1. Fixture chart data stays in the fixture profile.

Start records an armed marker before adapters open. Stop closes admission and awaits socket teardown. Stop with open inventory, emergency Stop and interrupted sessions retain inventory and require explicit reconciliation. Recovery starts only markets needed for guarded exits using each position's recorded fee schedule. Stale books, unavailable rules, or an unsellable residual retain the exit intent. The operator cannot reset a latch with open inventory. The preview rejects controls server-side.

Development and supervised paper sessions use isolated ledgers and an explicit verified prebuild. The Spot profile is offline-verified. The former scanner and non-Binance clients are available in the historical Git checkpoint. [Testing and acceptance](TESTING_AND_ACCEPTANCE.md#phase-2-binance-spot-paper) · [Archived source](LEGACY_ARBITRAGE_REFERENCE.md#recover-archived-source)

### Archived cross-exchange configuration

| Setting | Owner and current behavior |
| --- | --- |
| `API_HOST`, `API_PORT` | API startup, loopback and default port 3001 |
| `ARBIX_MARKET_SYMBOLS` | Optional local API allowlist of 1–15 distinct comma-separated USDT base symbols, applied at Start |
| `ARBIX_ENABLE_PAPER_AUTOMATION` | Set to `1` for isolated PAPER-01 acceptance at API launch. Defaults off. Requires healthy file-backed SQLite and explicit Start. |
| `ARBIX_PAPER_03_PAIR` | Optional launch-time selection of one Binance/Bybit trial pair. BTC/USDT is the default. ETH/USDT requires explicit selection. [Operator runbook](PAPER_03_OPERATOR_RUN.md) |
| `ARBIX_PAPER_03_BTC_MARK_USDT`, `ARBIX_PAPER_03_ETH_MARK_USDT` | Supply the single public reference mark for the selected trial pair. The profile derives conservative paper inventory and caps the trial at 40 USDT, one guarded submission and 90 seconds from explicit Start. Automation requires separate opt-in. |
| `ARBIX_DATABASE_PATH` | Engine path override, with a package-relative default at `apps/market-engine/data/arbix.sqlite` and `:memory:` available for isolation |
| `ARBIX_PAPER_WALLET_BASELINE` | JSON baseline entries for paper inventory. Once stored, omit the override to reuse the baseline or supply an equivalent explicit value. |
| `ARBIX_CAPITAL_ALLOCATIONS` | Explicit JSON global and complete per-exchange allocations. Saved settings prevail and explicit settings must match on restart. |
| `MAX_SAFETY_CAPITAL_LIMIT` | Protected startup ceiling between zero and USD 50, with zero excluded |
| `VITE_API_BASE_URL` | Dashboard client base URL, defaults to `/api` |
| `VITE_LIGHTWEIGHT_POLLING` | Optional dashboard dev/build setting `1` for page-scoped reads. The OPS-02 observer uses the full profile. |
| `ARBIX_SOAK_API_PORT` | Optional Vite proxy port for the isolated OPS-02 loopback API. Vite uses a distinct cache for that port. |
| `LOG_LEVEL` | Present in the example environment file. The current logger uses its constructor argument with an `info` default. No runtime read of this variable was found. |

The OPS-02 harness runs deterministic financial scenarios across short-lived child processes. The separate public-feed runner measures production adapters and eight serialized API reads through the local listener. The worker owns both ends of those loopback HTTP requests and runs the socket and lifecycle drills. A separate observer hosts Vite on a read-only loopback proxy with a bounded upstream connection pool and uses the installed Chromium browser to capture drill checkpoints. The worker waits for observer cleanup and records its evidence verdict alongside the measured verdict. [Operator procedure](OPS_02_PUBLIC_SOAK.md)

This architecture has no production deployment runbook, native exchange account reconciler, transfer subsystem, scheduled paper execution loop, or live-order implementation. The separate [roadmap](DEVELOPMENT_ROADMAP.md) tracks those decisions and approval gates. The [initial architecture note](architecture-initial.md) is retained as historical context.
