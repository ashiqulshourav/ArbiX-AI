# ArbiX-AI

**Binance Spot paper trading and USDⓈ-M Futures market charts**

Start with the [read-only Trading Terminal preview](#trading-terminal-fixture-preview) or the [isolated Spot paper profile](#binance-spot-paper-profile). The standard launcher serves a read-only demo unless the operator selects Spot paper. Spot execution is simulated and requires explicit Start. Futures execution is inactive.

Start with the [living project master](docs/PROJECT_MASTER.md) for architecture,
development history, and governance. The [current handoff](docs/CURRENT_HANDOFF.md)
records the next task and the current verification status.

## Archived arbitrage product

The cross-exchange material below records historical interfaces and acceptance work. Those product pages and APIs are absent from the current launcher. Use the [archived PAPER-03 runbook](docs/PAPER_03_OPERATOR_RUN.md) to interpret existing evidence.

### Original project goals

- Monitor multiple cryptocurrency exchanges in real time.
- Discover and map common trading pairs across exchanges.
- Analyze order books and executable market depth.
- Detect cross-exchange arbitrage opportunities.
- Evaluate potential profitability after fees and slippage.
- Simulate automated buy/sell execution.
- Track virtual balances, trades, and portfolio performance.
- Enforce configurable capital allocation and risk limits.
- Handle execution failures and shutdown safely.
- Provide a professional dashboard for monitoring the entire system.

## Supported Exchanges

| Exchange | Market Data |
| -------- | ----------- |
| Binance  | Spot        |
| Bybit    | Spot        |
| OKX      | Spot        |
| Gate.io  | Public spot diagnostics (opt-in) |

The system uses public market data. Exchange-specific trading constraints are considered during market validation.

## Technology Stack

**Backend**

- Node.js
- TypeScript
- Fastify
- WebSocket

**Architecture & Tooling**

- Modular Monorepo
- pnpm Workspaces
- Shared market-data and execution services

**Frontend**

- React
- TypeScript
- Vite
- React Router

## Core Components

| Component            | Responsibility                                   |
| -------------------- | ------------------------------------------------ |
| Market Discovery     | Discovers available spot markets                 |
| Market Mapper        | Maps common trading pairs across exchanges       |
| Order Book Manager   | Maintains order-book data                        |
| Exchange Adapters    | Connects to public exchange market streams       |
| Arbitrage Scanner    | Evaluates cross-exchange opportunities           |
| Trading Rules        | Validates exchange-specific market constraints   |
| Virtual Wallet       | Manages simulated balances                       |
| Paper Trade Executor | Simulates paired buy/sell execution              |
| Risk Manager         | Enforces trading and portfolio risk rules        |
| API Server           | Exposes runtime information and engine endpoints |

## Current Implementation

The following core components have been implemented:

- Multi-exchange market discovery and mapping.
- Trading-pair validation.
- Binance, Bybit, and OKX public order-book integration.
- Multi-coin order-book management.
- Cross-exchange arbitrage scanning.
- Order-book-depth-based opportunity evaluation.
- Trading-rule validation.
- Virtual wallet and portfolio management.
- Callable paper buy/sell simulation. The local API scans on demand and exposes paper diagnostics.
- Risk management.
- Trade cooldown.
- Daily trade limits.
- Duplicate trade protection.
- Paper execution reliability safeguards.
- Fastify API bootstrap and market-engine runtime.
- Scanner rejection diagnostics and trading-rule failure details.

Implementation and verification are ongoing. Not every component or edge case should be considered production-ready.

## API Endpoints

The local market-engine API currently exposes:

| Endpoint          | Description                    |
| ----------------- | ------------------------------ |
| `GET /health`     | Service health                 |
| `GET /status`     | Runtime status                 |
| `GET /markets`    | Selected mapped markets        |
| `GET /orderbooks` | Current order-book information |
| `GET /risk`       | Risk-management status         |
| `GET /portfolio`  | Virtual portfolio              |
| `GET /arbitrage`  | Arbitrage scan results         |
| `GET /capital` | Active allocations and reservation exposure |
| `POST /capital` | Validated paper capital settings update |
| `POST /control/start` | Request paper runtime startup |
| `POST /control/stop` | Request graceful paper runtime stop |
| `POST /control/emergency-stop` | Block paper execution immediately and begin feed shutdown |
| `POST /control/reset-emergency-stop` | Clear the emergency latch after safe reconciliation and teardown |

Default local API address:

`http://127.0.0.1:3001`

## Risk & Capital Protection

Capital protection is a central design requirement.

Implemented paper controls include:

- Configurable global capital allocation limit.
- Configurable per-exchange allocation limits.
- Available wallet balance validation.
- Trade exposure limits.
- Daily loss limits.
- Daily trade limits.
- Cooldown and duplicate-trade protection.
- Safe handling of incomplete or failed paired executions.

The global paper capital hard maximum is **USD 50**. The active global limit can
be configured within the startup safety ceiling, and all per-exchange allocations
must fit within the active global limit. `MAX_SAFETY_CAPITAL_LIMIT` accepts a
positive decimal up to 50. When an active global limit is omitted, it starts at
the effective startup ceiling. An explicit limit above its ceiling is rejected.
Raising the hard maximum in a future phase requires a separately approved safety design.

The API stores active global and per-exchange limits in SQLite. `POST /capital`
validates the proposed limits against active reservations and commits them before
they take effect. Restart restores them before restoring reservations. The
current `MAX_SAFETY_CAPITAL_LIMIT` still bounds the saved active limit. The
ceiling stored with a row records the ceiling at the time of its last update.

To explicitly supply startup allocations, set `ARBIX_CAPITAL_ALLOCATIONS` to a
JSON object with the active global limit and the complete exchange allocation
map. Use decimal strings for all amounts.

```powershell
$env:ARBIX_CAPITAL_ALLOCATIONS = '{"globalMaxCapitalAllocation":"40","exchangeAllocations":{"binance":"20","bybit":"20"}}'
```

- With no saved settings and no active reservations, startup stores the configured
  limits. When omitted, the active limit starts at the safety ceiling and the
  exchange allocation map is empty.
- With saved settings, omit `ARBIX_CAPITAL_ALLOCATIONS` to restore them. If
  supplied, the global limit and all exchange allocations must match the saved
  settings. To change saved limits, use `POST /capital` after successful hydration.
- With active reservations and no saved settings, supply a verified global limit
  and an allocation for every exchange holding exposure. Startup fails closed
  if all outstanding reservations cannot fit within the supplied limits. Wallet
  inventory and old fills cannot establish historical allocations. After hydration,
  `/status` lists IDs of any legacy reservations released against a verified durable
  resolution in `startupReconciledReservations`.

## Safe Bot Lifecycle

The engine uses explicit runtime states:

- STOPPED
- STARTING
- RUNNING
- STOPPING
- ERROR

**Stop** blocks new paper executions, drains active cycles, and closes public
feeds. A drain timeout engages **Emergency stop**, which skips the remaining
drain and preserves all unresolved cycles and reservations. Adapter cleanup has
its own deadline and reports unconfirmed closure.

On a file-backed database, a confirmed emergency latch or an interrupted run
blocks **Start** after restart. Use **Reset emergency stop** after
confirmed teardown and safe reconciliation, then **Start** explicitly. Status
shows outstanding exposure and any failure to persist the latch.

## Architecture Principles

ArbiX-AI prioritizes:

1. Correctness over aggressive execution.
2. Realistic order-book and liquidity analysis.
3. Fee- and slippage-aware profitability evaluation.
4. Independent exchange wallet and inventory accounting.
5. Centralized capital and risk enforcement.
6. Reliable paired-execution handling.
7. Explicit runtime state management.
8. Modular, testable, maintainable TypeScript code.

Cross-exchange arbitrage requires sufficient pre-funded inventory on both exchanges. A purchase on one exchange does not automatically make that asset available for sale on another exchange.

## Development Roadmap

The Phase 6.7 implementation persists capital configuration across restarts.
ACC-01 capital and persistence integration and OPS-01 emergency control acceptance
are complete. OPS-02 automated acceptance and local startup recovery passed. The extended public soak awaits operator approval.
For delivered features, coverage and future approval gates, see the
[feature registry](docs/FEATURE_REGISTRY.md) and [development roadmap](docs/DEVELOPMENT_ROADMAP.md).

## Future Scope

Exchange account integration is deliberately postponed.

Only after the paper-trading system, safety controls, and tests are complete and reviewed may read-only exchange account access be considered for balance and account-information retrieval.

Any future live-trading capability would require separate explicit approval and security review.

## On-demand local operation on Windows

For the current product, use the [Binance Spot paper profile](#binance-spot-paper-profile). The older lifecycle commands and messages in the following arbitrage sections apply to the archived checkout.

Install the workspace dependencies once with `pnpm install`. Then run this from the repository root in PowerShell.

```powershell
.\scripts\Start-Arbix.ps1
```

Open [the local dashboard](http://127.0.0.1:5173). A healthy session starts in **STOPPED**. Select **Start** when you want to connect the public feeds and scan. The launcher serves the built dashboard and API from one loopback process. It uses a file-backed paper database and defaults to BTC and lightweight dashboard polling. An explicit `ARBIX_MARKET_SYMBOLS` or `VITE_LIGHTWEIGHT_POLLING` setting takes precedence. Existing paper capital and database settings still apply. The launcher has no startup registration or automatic restart.

Start and stop whenever the PC and internet are available. Research can use those ordinary local sessions. Fixed UTC windows and peak-hour comparisons are optional.

1. Select **Stop** and confirm. The runtime blocks new cycles, gives in-flight work time to settle through the existing paper reconciliation path, and closes the public feeds. Check for **STOPPED** and zero active or unresolved executions. The dashboard and database stay available for review.
2. Press **Enter** in the launcher terminal to end the local session. **Ctrl+C** also requests graceful shutdown. You can request exit while the engine is running and the same drain applies. Wait for `ArbiX API and paper database closed.` before closing the terminal or shutting down Windows.
3. If Stop reports **ERROR** or requires emergency attention, review the pending executions and reservations. **Emergency stop** blocks admission immediately and retains unresolved holds. Reset becomes available after the existing reconciliation and teardown checks pass. A reset leaves the engine **STOPPED** and a new **Start** is required.

Closing the terminal window, ending the process, or shutting down Windows can interrupt cleanup. If the terminal disappears before the confirmed close message, treat the stop as unconfirmed. A leftover writer marker requires the explicit recovery procedure below. An armed run reopens with the interrupted emergency latch. Use the existing reviewed paper reconciliation path for unresolved exposure before resetting. [Node.js console signal behavior](https://nodejs.org/download/release/v24.11.0/docs/api/process.html#signal-events) · [Operator recovery](#recover-a-stale-local-writer-lock)

The interactive API, standalone development scanner, and bounded paper-capture commands share a process-held checkout lock. The local launcher and the default manual dashboard also use the same fixed port. Stop any existing session before switching modes. The API worker and SQLite writer retain their own lifecycle and ownership checks.

### Opportunity history

Open **Arbitrage Scanner → Opportunity history** during a local session. The interactive API records existing scanner requests while the engine is **RUNNING**. In lightweight mode, Overview, Arbitrage Scanner, and System Monitor request scans. Stopped sessions can review saved hours without opening feeds.

Each UTC hour shows the scan count, distinct positive opportunities, summed first net estimates, peak net estimate, sampled duration, and the scanner's diagnostic counts. A distinct opportunity begins when a symbol, ordered venue pair, and configured quantity first return a positive estimate. A missing positive result, more than 30 seconds between samples, or a session stop ends continuity. Duration sums the time between qualifying observations per route and splits it at UTC hour boundaries. An isolated observation has zero duration. Scanner reason counts can overlap and depend on how often the scanner is requested.

SQLite retains up to 168 UTC hourly aggregates. The API batches dirty hours at most once per minute when scans arrive, and flushes pending hours on Stop or graceful exit. An interrupted process can lose the unsaved batch. The history represents diagnostic estimates at the configured scan sizes. [Verification](docs/TESTING_AND_ACCEPTANCE.md#on-demand-opportunity-history)

### Session profitability research

Open **Arbitrage Scanner → Session research** after Start. **Running** measures elapsed time from RUNNING until admission closes. **Sampled** adds the time between existing scans no more than 30 seconds apart. It excludes idle gaps, startup, and shutdown drain. **Fresh scans** shows how many sampled scans reached depth evaluation for at least one fresh paired direction, out of all scans in the session. A session with no requests has zero sampled time and no fresh samples. These numbers describe scan coverage and leave unobserved feed time unverified.

**Estimated net** sums the first positive estimate per distinct episode. **Settled paper P&L** is read after Stop from completed USDT paper cycles admitted in that session, including paired losses and completed recoveries. It excludes zero fills and cycles with unreleased holds. `0 (0 cycles)` means the ledger shows no qualifying settlements. An unconfirmed stop keeps its own status and the reported P&L covers only settlements recorded at that stop. The dashboard scanner remains diagnostic-only.

SQLite keeps the latest 12 finalized reports. The API adds one staged report on Stop or graceful exit using the existing writer. A force-closed session may leave hourly evidence from earlier batches and no finalized report. The optional bounded capture supplies delayed, inventory-aware paper execution evidence. [Capture workflow](#validate-btcusdt-with-a-short-paper-capture) · [Verification](docs/TESTING_AND_ACCEPTANCE.md#operator-session-profitability-research)

### PAPER-01 automated paper execution

PAPER-01 defaults to **Disabled**. For an isolated automated paper session, set `ARBIX_ENABLE_PAPER_AUTOMATION=1` in the launcher shell. Use a separate file-backed `ARBIX_DATABASE_PATH` with a verified paper inventory baseline and allocations within the existing USD 50 hard maximum. The API still opens **STOPPED**. Confirm **Paper automation · Enabled for this launch** in Engine Control, then explicitly select **Start**. PAPER-02 passed bounded Windows acceptance with controlled books. Public-feed admission and extended operation require separate evidence.

```powershell
$env:ARBIX_ENABLE_PAPER_AUTOMATION = '1'
try { .\scripts\Start-Arbix.ps1 }
finally { Remove-Item Env:ARBIX_ENABLE_PAPER_AUTOMATION }
```

Public book changes enqueue a market once. PAPER-01 examines at most one changed market per second and holds at most one candidate for a 250 ms recheck with a one-second deadline. A qualifying recheck requires fresh paired books and at least one newer observation. The existing executor applies trading rules, risk, venue-local inventory, and both capital holds before admission. The default paper fill model uses rechecked executable depth. Scanner refreshes remain diagnostic. Engine Control shows the latest candidate estimate, and **Session research** shows durably settled paper P&L after Stop.

The coordinator ranks both ordered directions at the same base quantity and queues the highest estimated net that passes the existing 0.01 USDT floor and read-only admission checks. Available balances account for active holds. The coordinator repeats admission checks at recheck, and the guarded executor owns reservation and settlement. An unfunded direction cannot consume the trial submission. [Phase 1 verification](docs/TESTING_AND_ACCEPTANCE.md#multi-exchange-phase-1-bidirectional-paper-selection)

Stop, Emergency stop and graceful exit cancel pending rechecks. An unresolved or uncertain outcome pauses automation and preserves committed legs and reservations. Review the engine status and resolve exposure through the existing in-process paper reconciliation and recovery path before restarting. An interrupted ledger keeps its existing recovery and reset requirements. [Safety invariants](docs/SAFETY_INVARIANTS.md) · [PAPER-01 verification](docs/TESTING_AND_ACCEPTANCE.md#paper-01-automated-paper-execution)

#### PAPER-02 operator check

1. Choose an isolated file-backed paper ledger with a reviewed baseline and allocations. Launch `.\scripts\Start-Arbix.ps1` with the opt-in cleared. Confirm **STOPPED** and **Paper automation · Disabled**. Select **Start** and check that `paperAutomation.submissions` in `/api/status` stays zero. Select **Stop**, then press Enter and wait for `ArbiX API and paper database closed.`
2. Relaunch with the documented opt-in. Confirm the engine still opens **STOPPED**. Select **Start** and observe Engine Control. Use **Stop** to finish. If a candidate settles, compare **Last estimate** with **Settled paper P&L** in **Arbitrage Scanner → Session research**. Record a session with no qualifying candidate as such.
3. Reopen the same paper ledger. Confirm settled history survives and exposure agrees with the prior Stop result. When the runtime reports an unresolved cycle, keep its reservation intact and follow the existing reconciliation, reset and writer-lock recovery procedures. Use the isolated fixtures for deliberate write failures and process interruptions. [Acceptance matrix and serial test commands](docs/TESTING_AND_ACCEPTANCE.md#paper-02-independent-windows-operating-acceptance)

### Paper Execution Monitor

Open **Paper Execution Monitor** from the dashboard, or use `/paper-execution`. It uses one scoped status read per dashboard refresh. The page is read-only. Use the shared Engine Control for Start, Stop, Emergency stop, and reset.

- Follow Binance and Bybit connection and book freshness for the selected PAPER-03 pair, or BTC/USDT in ordinary operation. Review scanner rejection counts and PAPER-01 detection, recheck and executor outcomes. With automation off, the latest existing diagnostic scan can supply rejection counts. Opening the monitor itself does not run a scan.
- Use **Market Economics** to compare both directions at the scanned size. It shows best prices and gross spread, depth-priced cost and proceeds, gross and signed net estimates, both configured fee estimates, fee-only break-even, and the gap to the configured minimum net. Funding is assessed at evaluation against the paper wallet, current allocations and active holds. The best funded estimate can still be a loss.
- Each direction has a UTC evaluation time and a freshness label. An evaluation without a validated quote leaves its metrics unavailable. Market Economics receives only the existing opted-in coordinator scans. The latest observations and session best stay in memory through Stop and reset on the next Start or process exit.
- Compare the candidate estimate with the last finalized session's settled paper P&L. Estimated delayed slippage is the signal gross estimate minus the gross estimate at a qualifying recheck. Fill slippage is unavailable for interactive sessions. Both legs show reported fills, fees and residual base exposure. The view prioritizes active and unresolved cycles and shows up to six cycles and six active capital holds.
- The spot fee table shows buy and sell maker and taker rates, denomination, source, version and evidence status for the monitored pair. Select the published standard estimate explicitly with `$env:ARBIX_SPOT_FEES = 'standard-estimate'`, or load independently checked account rates using the documented JSON format. Missing required fees block PAPER-03 Start. [Fee configuration](docs/SPOT_FEE_CONFIGURATION.md)
- Read cumulative process CPU time, current RSS, uptime and the reported SQLite availability or write-block reason. SQLite status reflects existing runtime checks.

[Monitor verification](docs/TESTING_AND_ACCEPTANCE.md#paper-execution-monitor) · [Market Economics verification](docs/TESTING_AND_ACCEPTANCE.md#paper-execution-market-economics)

### Trading Terminal fixture preview

The Binance terminal opens at **Home**. Use its sidebar for Markets, Spot, Futures, Positions, Strategies, News, Backtesting, Performance, Risk Management, and Settings. Dark is the default theme. Change it from Settings or the header.

To inspect the navigation without launching ArbiX or preparing a build, run the dashboard-only fixture preview.

```powershell
pnpm --config.verify-deps-before-run=false --filter @arbix/dashboard dev --mode terminal-preview
```

Open [the read-only fixture preview](http://127.0.0.1:5174/). Use **Ctrl+C** in its terminal to close it. The preview serves local fixture responses, rejects mutation requests and has no upstream API proxy. Port 5173 and any existing launcher are independent of this preview.

The fixture portfolio shows separate Spot and USDⓈ-M Futures values under **DEMO DATA**. Today's trading statistics are unavailable in demo mode. Select a row in the virtualized [Positions preview](http://127.0.0.1:5174/positions) to see position details, switch intervals and inspect entry, exit, stop-loss and take-profit overlays. [Verification](docs/TESTING_AND_ACCEPTANCE.md#binance-terminal-activity-charts-and-product-cleanup)

### Binance Spot paper profile

The opt-in Windows Spot paper profile uses a separate SQLite ledger, Binance public Spot books and a guarded experimental trend strategy. Home counts each fully closed position once on its UTC exit day. Breakeven positions count toward the denominator of win rate. Today's realized net P&L includes the fee-net portion of every persisted exit fill that day, including partial exits. Position marks and unrealized P&L show freshness separately. The Futures balance is unavailable.

Select a persisted Spot position for Binance OHLCV and up to 12 recent durable exit markers. During an explicitly started Spot session, the Futures page offers on-demand BTCUSDT and ETHUSDT trade candles and a separately labeled Binance mark snapshot. The last traded price comes from OHLCV. Executable Futures quotes are unavailable. Use **Refresh chart** for another snapshot after the cache ages. Candle refresh opens no WebSocket and adds no polling loop. [Binance Spot market data](https://developers.binance.com/docs/binance-spot-api-docs/rest-api/market-data-endpoints) · [Binance USDⓈ-M Futures market data](https://developers.binance.com/en/docs/catalog/core-trading-derivatives-trading-usd-s-m-futures/api/rest-api/market-data)

Use a new PowerShell terminal from the checkout root after closing the earlier launcher. Prepare the verified dashboard once for the new checkout using the documented builder. The following opens an empty, isolated development Spot paper ledger while the engine is STOPPED and automation is off.

```powershell
pnpm --filter @arbix/market-engine exec node --import tsx src/api/prepare-paper03-dashboard.ts
$env:ARBIX_SPOT_PAPER = '1'
$env:ARBIX_SPOT_PAPER_AUTOMATION = '0'
$env:ARBIX_SPOT_PAPER_DB = Join-Path $PWD.Path ('tmp\spot-paper-' + [guid]::NewGuid().ToString('N') + '\spot.sqlite')
$env:ARBIX_SPOT_FEES = 'standard-estimate'
.\scripts\Start-Arbix.ps1
```

Open [Trading Terminal](http://127.0.0.1:5173/terminal) or [Positions](http://127.0.0.1:5173/terminal/positions). For an enforced read-only preview, close the STOPPED launcher with Enter, keep the same paper database path, set `$env:ARBIX_READ_ONLY_PREVIEW = '1'` and run the same launcher. This requires an existing Spot ledger and disables all Spot lifecycle mutations, including direct Start and chart requests to Binance. For a preview that opens no SQLite ledger, use the [fixture preview](#trading-terminal-fixture-preview).

Only a separately supervised Spot session should opt into the strategy using `ARBIX_SPOT_PAPER_AUTOMATION=1` with the preview flag unset. Start is always explicit. Use one or two base symbols in `ARBIX_MARKET_SYMBOLS` with matching [fee configuration](docs/SPOT_FEE_CONFIGURATION.md). Stop with retained inventory latches the session. **Recover open inventory** explicitly opens only the required public books for guarded exits. An off-grid or below-minimum remainder stays in the ledger and blocks reset. Use a fresh development ledger or fixture backend for experimentation. Preserve ledgers and evidence as separate files and leave production deployment gated. [Spot architecture and limits](docs/architecture.md#binance-spot-paper-phase-2)

### Read-only dashboard preview

Use `ARBIX_READ_ONLY_PREVIEW=1` with the Windows launcher, a verified dashboard prebuild, and a fresh isolated SQLite ledger. The shared controls show **Read-only preview** and disable **Start**. The API rejects direct Start requests with HTTP 409 before discovery, and PAPER-01 stays disabled even if opted in by the shell. Stop and Emergency stop retain their existing protections. Open `/paper-execution` to inspect the unavailable Market Economics state without opening exchange connections. [Preview launch and shutdown](docs/PAPER_03_OPERATOR_RUN.md#preview-the-dashboard-with-feeds-off)

### PAPER-03 bounded public-market trial

Run one supervised Binance/Bybit pair on an isolated paper ledger. BTC/USDT remains the default with `ARBIX_PAPER_03_BTC_MARK_USDT`. For ETH, set `ARBIX_PAPER_03_PAIR=ETH/USDT` and `ARBIX_PAPER_03_ETH_MARK_USDT` to the corresponding public reference price. Use only the mark for the selected pair. The launcher fixes the pair for the session, caps allocation at 40 USDT, and requires compatible venue rules and funded size before opening feeds. It opens **STOPPED**. Explicit automation opt-in and dashboard **Start** are required. The trial permits one guarded submission and requests **Stop** after 90 seconds, including discovery time. [Operator procedure](docs/PAPER_03_OPERATOR_RUN.md)

The trial uses one immutable scope for discovery, rules refresh, books, candidate selection, and the monitor. Only the selected symbol on Binance and Bybit is enrolled, with one connection per venue. Market Economics reports the latest freshness and funding at evaluation for both routes, and retains one best funded estimate for the session. [Phase 2 verification](docs/TESTING_AND_ACCEPTANCE.md#multi-exchange-phase-2-scoped-paper-session)

For a separately approved trial, set `ARBIX_PAPER_03_FUNDING=bidirectional` with a new isolated ledger. The selected profile seeds both venues with USDT and the base asset within the 40 USDT marked budget. It evaluates up to three funded shared quantities. The default one-direction profile keeps its existing seed. Both profiles use the explicitly selected fee rates and denominations. [Operator procedure](docs/PAPER_03_OPERATOR_RUN.md#launch-and-check-stopped-after-operator-approval) · [Offline evidence](docs/TESTING_AND_ACCEPTANCE.md#explicit-binance-and-bybit-spot-fees)

The Phase 3 offline profile exercises all six ordered routes across Binance, Bybit and OKX with one symbol, fixture discovery and fixture adapters. The BTC/USDT public REST check established OKX's base lot rules, market-order cap units and published 0.1% regular taker rate. The instrument-specific quote minimum remains unverified and blocks OKX paper admission. Funding all six directions at the existing sizing targets exceeds the 40 USDT marked inventory budget. The operator launcher uses Binance and Bybit only. [Offline verification](docs/TESTING_AND_ACCEPTANCE.md#multi-exchange-phase-3-offline-okx) · [Public metadata and funding](docs/TESTING_AND_ACCEPTANCE.md#phase-3-okx-btcusdt-public-metadata-verification)

Verify the existing dashboard from the repository root with `pnpm --filter @arbix/market-engine exec node --import tsx src/api/prepare-paper03-dashboard.ts --verify`. Omit `--verify` to prepare a missing or stale build, or publish a verified build left staged by a Windows file error. PAPER-03 launch and reopen require a verified receipt from this checkout. Before Start, verify the pair, funding profile and actual Binance and Bybit allocations in the Paper Execution Monitor. [Preparation and status checks](docs/PAPER_03_OPERATOR_RUN.md)

The trial panel also shows the reference, base quantity and Stop deadline. Save the actual P&L and leg/hold evidence after Stop and verify it on reopen with the same pair and automation off. The second BTC trial and the ETH trial verified timed Stop and clean reopen with no qualifying candidates. The ETH trial also verified funded sizing against the current venue rules. Market-driven execution acceptance remains pending. [BTC trial evidence](docs/TESTING_AND_ACCEPTANCE.md#paper-03-second-supervised-public-trial) · [ETH trial evidence](docs/TESTING_AND_ACCEPTANCE.md#paper-03-supervised-ethusdt-public-trial)

The PAPER-03 wallet still starts with Binance USDT and Bybit base inventory. Both directions can qualify when their actual venue-local balances support them. The scoped API reports the theoretical minimum starting inventory for both directions at the reference price, including fees, for the selected size and the smallest rule-valid size. This reference calculation leaves the wallet and its allocations untouched. [Funding interpretation](docs/PAPER_03_OPERATOR_RUN.md#interpret-bidirectional-funding)

## Development Setup

Requirements:

- Node.js 24+
- pnpm 12+

Install dependencies:

```bash
pnpm install
```

Start the market-engine API in development mode:

```bash
pnpm --filter @arbix/market-engine dev:api
```

Start the dashboard in a second terminal with `pnpm dev:dashboard`. The
development API opens with paper operation stopped. Use **Start** to discover
markets and connect the public feeds. A source reload closes the old worker and
its database before the next worker starts. Use **Start** again after reload.
Ctrl+C shuts down the development API and releases its SQLite writer lock.

To include Gate.io in the public scanner, start the API from PowerShell with the
flag below, then select **Start** in the dashboard. Gate.io is a public-data-only venue.

```powershell
$env:ARBIX_ENABLE_GATE_PUBLIC_SPOT = '1'
pnpm --filter @arbix/market-engine dev:api
```

### Lightweight local paper operation

Set `ARBIX_MARKET_SYMBOLS=BTC` in the API process environment to enroll and scan BTC/USDT only. The value accepts 1–15 distinct comma-separated USDT base symbols. Public catalogue discovery and normal metadata validation still apply. The API waits for explicit Start. Set `VITE_LIGHTWEIGHT_POLLING=1` for the dashboard dev server or build to fetch shared status and book health plus the active page's data. The Order Books page uses three reads per refresh in this mode. The OPS-02 observer uses the full polling profile. [Configuration](docs/architecture.md#configuration-and-operational-limits)

### Screen captured books offline

Run from the repository root using an absolute capture path. The command streams JSONL and prints one JSON report on stdout.

```powershell
pnpm --filter @arbix/market-engine --silent paper:screen 'D:\captures\btc-window.jsonl' --max-frames 2000
```

Use one JSON object per line. The first line describes one scheduled window and an immutable snapshot of both venues' market rules. `rulesAt` is the older observation timestamp of the two catalogues. The following example uses synthetic values.

```jsonl
{"version":1,"source":"synthetic example","start":1797681600000,"end":1797681605000,"rulesAt":1797681600000,"quantity":"0.2","capital":"50","baseMark":"100","usdPerUsdt":"1","inventory":{"binance":{"USDT":"22"},"bybit":{"BTC":"0.2"}},"markets":[{"exchange":"binance","exchangeSymbol":"BTCUSDT","symbol":"BTC/USDT","baseAsset":"BTC","quoteAsset":"USDT","priceTickSize":"0.01","quantityStepSize":"0.001","minQuantity":"0.001","minNotional":"5"},{"exchange":"bybit","exchangeSymbol":"BTCUSDT","symbol":"BTC/USDT","baseAsset":"BTC","quoteAsset":"USDT","priceTickSize":"0.01","quantityStepSize":"0.001","minQuantity":"0.001","minNotional":"5"}]}
{"at":1797681600000,"books":{"binance":{"observedAt":1797681600000,"bids":[{"price":"99","quantity":"1"}],"asks":[{"price":"100","quantity":"1"}]},"bybit":{"observedAt":1797681600000,"bids":[{"price":"103","quantity":"1"}],"asks":[{"price":"104","quantity":"1"}]}}}
```

- Use Unix milliseconds for `start`, `end`, `rulesAt`, `at` and `observedAt`. `at` is when the frame was available for a decision. Combine same-millisecond changes in one frame and order subsequent frames by strictly increasing `at`. Include only the changed venues. Use `null` for a disconnected or invalid venue book. Supply at most ten aggregated price levels per side.
- Use one USDT spot market on two of Binance, Bybit or OKX. Supply a fixed base quantity, capital in USDT up to the USD 50 equivalent, a starting base price in USDT, USD per USDT and venue-local balances. Use a lower `capital` when evaluating a lower protected ceiling. The screen allocates half the budget to each venue. Optional `minNet` is a decimal USDT threshold and defaults to `"0.01"`. Optional `extraCostBps` adds a cost buffer on each leg and defaults to `5`.
- Each input is limited to 8 MiB, 16 KiB per line and 10,000 frames, with a lower limit available through `--max-frames`. A scheduled window spans at most 24 hours. Books expire after two seconds and the pinned rule snapshot expires after five minutes. Use a new capture window when venue rules refresh or change. Include quiet and unavailable time in scheduled windows.
- Compare distinct eligible episodes and fresh coverage per UTC hour, using scheduled milliseconds as the denominator. Each direction includes time eligible and the best one-cycle estimate with fees, depth impact, the extra cost buffer and paired capital hold. Balances are fixed screening inputs. The result measures candidate capacity and frequency before any fills or inventory depletion. Held-out paper fills and settled P&L require validation through the guarded executor. [Decision criteria](docs/DEVELOPMENT_ROADMAP.md#shortest-proposed-path-to-a-profitability-decision)

### Validate BTC/USDT with a short paper capture

Use a new local scratch directory. This starts Binance and Bybit public BTC/USDT feeds through the normal runtime and records a 10–45 second window. The runner samples changed books every 250 ms, waits at least one interval to recheck a candidate, and calls the guarded paper executor only when the edge and venue-local funding still pass. The shorter configured startup ceiling applies. The default paper budget is 48 USDT with equal allocations, seeded quote cash and pre-positioned BTC on both venues. The USDT-to-USD research assumption is 1:1.

```powershell
$captureDir = Join-Path (Get-Location) ('tmp/btc-paper-validation-' + [DateTime]::UtcNow.ToString('yyyyMMdd-HHmmssfff'))
pnpm --filter @arbix/market-engine --silent paper:validate --seconds 30 --out-dir $captureDir
```

The directory contains `capture.jsonl` for `paper:screen`, `report.json` with opportunity counts, fees and slippage measurements, and a separate `paper.sqlite` store. The runner closes and reloads the ledger before reporting settled trades, retained holds and wallet movements. Quote estimates remain available when there are zero fills. Realized slippage is unavailable for those windows. Keep scratch files local. [Latest evidence and limitations](docs/TESTING_AND_ACCEPTANCE.md#bounded-btcusdt-paper-validation)

### PROF-02 multi-window BTC/USDT research

This optional comparison has its own preselected UTC timetable. Ordinary local research and development can proceed using operator-chosen sessions.

Create one local study before its first slot. The plan fixes four five-minute UTC start slots on that date, labelled Asia at 02:00, Europe at 08:00, US at 14:00 and quiet comparison at 22:00. These are sampling labels. Allow time for startup and the full capture inside each slot.

```powershell
$date = [DateTime]::UtcNow.AddDays(1).ToString('yyyy-MM-dd')
New-Item -ItemType Directory -Force -Path tmp | Out-Null
$study = Join-Path (Get-Location) "tmp/prof-02-$date"
pnpm --filter @arbix/market-engine --silent paper:research plan --study $study --date $date --seconds 30
```

Run each capture separately at the listed UTC time and wait for it to exit. Run the final command any time to rebuild the comparison from the available receipts. A missed or incomplete window stays visible in the report.

```powershell
pnpm --filter @arbix/market-engine --silent paper:research capture --study $study --window asia
pnpm --filter @arbix/market-engine --silent paper:research capture --study $study --window europe
pnpm --filter @arbix/market-engine --silent paper:research capture --study $study --window us
pnpm --filter @arbix/market-engine --silent paper:research capture --study $study --window quiet
pnpm --filter @arbix/market-engine --silent paper:research report --study $study
```

- Each changed Binance/Bybit BTC/USDT book pair is evaluated at 10, 15 and 20 USDT targets using the recorded reference mark and the common legal quantity grid. Quantities round down. The report records the actual quantities, fees, depth impact, rejection reasons, and any sizes that share a quantity or fall below the minimum. VWAP leg values can differ from the targets.
- One paper SQLite ledger carries balances, holds and risk across all slots. At the default 48 USDT study budget, Binance starts with 24 USDT and Bybit starts with up to 24 USDT of BTC at the initial mark. This funds the Binance-buy direction for larger sizes within the ceiling. Both directions are screened and inventory rules determine which can execute. A lower configured startup ceiling applies.
- A continuous opportunity counts once per size and once in the merged direction count. A guarded attempt requires a funded, positive candidate at the 250 ms recheck. Among eligible rechecks the highest net quote is selected once per continuous direction episode. The report includes recheck slippage where observed and settled results from the reopened ledger. Counts restart where the books are unavailable or between separate windows.
- The study keeps the manifest, per-window chronological quote and decision evidence, hash-checked receipts, and one paper ledger under `tmp/`. Reporting reads those files offline in planned order. Captures share a process-held lock with `paper:validate`, and a study verifies its last completed inventory and ledger totals before starting another window.
- A default window uses one Node process, two public WebSockets, one SQLite writer and roughly 120 sampling ticks. The four default windows record 120 seconds total across the day. Depth is shared across the size checks. Receipts include sampled RSS and process CPU time. Production CPU, RAM and disk usage still require measurement on the operator machine. [Verification](docs/TESTING_AND_ACCEPTANCE.md#prof-02-multi-window-research)

### Recover a stale local writer lock

If startup reports a writer lock, check the owner PID in `<database>.writer.lock`.
If it exists, stop the owning API through its terminal and wait for it to close.
A reused PID, inaccessible process, or foreign host requires investigation. If
the recorded process is absent and the store is on its original local host,
stop the blocked API and run from the repository root:

```powershell
$store = Join-Path (Get-Location) 'apps/market-engine/data/arbix.sqlite'
pnpm --filter @arbix/market-engine recover:writer-lock --local $store
.\scripts\Start-Arbix.ps1
```

Use the actual configured path when `ARBIX_DATABASE_PATH` is set. Relative paths in the launcher resolve from `apps/market-engine`. Recovery removes
the verified stale marker and leaves SQLite, WAL, and SHM files intact. Keep
the separate `.writer.lock.recovery` guard, which serializes recovery commands.
If the reopened API reports a durable emergency latch, use **Reset emergency
stop** once the API reports it is eligible, then use **Start**. Unresolved
executions and their holds still require safe reconciliation.

### API paper wallet baseline

Set `ARBIX_PAPER_WALLET_BASELINE` in the API process environment before the first
startup to seed simulated inventory. Each JSON array entry supplies an exchange
(`binance`, `bybit`, or `okx`), an asset symbol, and a nonnegative decimal string.
Asset symbols use 1 to 32 ASCII letters or digits. The API trims and uppercases
symbols and rejects duplicate exchange and asset combinations.

```powershell
$env:ARBIX_PAPER_WALLET_BASELINE = '[{"exchange":"binance","asset":"USDT","balance":"25"},{"exchange":"bybit","asset":"BTC","balance":"0.0002"},{"exchange":"okx","asset":"ETH","balance":"0.01"}]'
pnpm --filter @arbix/market-engine dev:api
```

- A pristine database stores the supplied baseline. An unset variable or `[]`
  establishes an empty baseline on first startup.
- On later startups, an unset variable uses the stored baseline. An explicit
  array must match it, including any zero-balance asset entries. Entry order,
  asset letter case, and equivalent decimal formatting can differ.
- Blank values, malformed JSON, added or removed assets, changed amounts,
  and invalid persisted records block engine startup. Inspect `/status` for the
  startup error. A populated database with no baseline requires operator review.
- The baseline supplies untouched balances. The SQLite wallet ledger supplies
  balances already changed by paper execution. Wallet balances are simulated
  inventory in asset units. Capital exposure remains subject to both the global
  ceiling and the per-exchange allocations. Cryptocurrency inventory is shown in
  native asset units with no estimated USD valuation.

### Onboard a populated legacy paper database

Stop the API and close all SQLite clients using the database. Onboarding accepts
an existing ArbiX schema v1 through v4 file without SQLite journal sidecars. It respects
the engine's writer lock. Prepare a JSON file in the baseline array format above
from the original simulated inventory. Include every ledger-touched exchange
and asset, including explicit `"0"` amounts for assets first funded by a paper
fill. Include every original untouched asset as well.

```powershell
pnpm --filter @arbix/market-engine run onboard:baseline --dry-run --db 'D:\paper\legacy.sqlite' --baseline 'D:\paper\original-baseline.json'
```

The dry run validates a temporary copy. It reports each ledger-verified balance,
each supplied balance without ledger evidence, and any executions still requiring
reconciliation. Review the original inventory against the report, especially the
untouched assets. By supplying `--approve`, you confirm the complete original
inventory and authorize applying it to the reviewed database snapshot.

```powershell
pnpm --filter @arbix/market-engine run onboard:baseline --apply --db 'D:\paper\legacy.sqlite' --baseline 'D:\paper\original-baseline.json' --approve '<approvalToken from dry run>' --backup 'D:\paper\legacy-before-onboarding.sqlite'
```

The backup path must be new. The tool writes and verifies the pre-migration file
before it opens the source for writing. A v1 schema upgrade and baseline insertion
commit together. Any failed validation or SQL write rolls back the transaction.
Keep the backup and, if recovery is needed, inspect or copy it to a separate path
with the engine stopped. The backup retains the original schema and financial rows.

Matching an established baseline produces an idempotent result. A differing
baseline or a changed review invalidates the apply request. Startup can use the
onboarded baseline by omitting `ARBIX_PAPER_WALLET_BASELINE`, or by supplying the
same entries. Unresolved executions retain their existing recovery requirements.
Legacy databases with pending WAL or journal files require separate SQLite
recovery and a clean close before review.

Wallet onboarding reviews existing capital settings and reservations. If there
are active reservations without saved settings, supply verified
`ARBIX_CAPITAL_ALLOCATIONS` for both onboarding commands and the first API
startup. The API commits the capital settings after successful hydration.

Check service health:

```bash
Invoke-RestMethod http://127.0.0.1:3001/health
```

Start the dashboard (the API should be running separately):

```bash
pnpm dev:dashboard
```

Open `http://127.0.0.1:5173`. The dashboard development server is bound to
loopback and proxies `/api` requests to the local market-engine API. The
overview only displays values exposed by the API; portfolio valuation,
available free-wallet value, historical market prices, and per-exchange socket
connectivity are not currently provided by its endpoints.

Run market-engine tests:

```bash
pnpm --filter @arbix/market-engine exec vitest run
```

Run TypeScript checks:

```bash
pnpm --filter @arbix/market-engine typecheck
```

## Project Philosophy

ArbiX-AI is not designed to chase every visible price difference.

It aims to identify opportunities that remain potentially profitable after accounting for execution costs, market depth, exchange constraints, and operational risks.

**The priority is building a dependable arbitrage system—not simply a fast one.**

---

**Project:** ArbiX-AI  
**Mode:** Paper Trading Only  
**Development:** In Progress
