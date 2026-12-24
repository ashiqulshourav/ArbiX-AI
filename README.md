# ArbiX-AI

ArbiX-AI is a Binance-only Spot and USDⓈ-M Futures trading ecosystem under development. The local terminal serves a read-only demo and separately opted-in Spot and isolated Futures paper profiles. Live orders and real account access require separate approval and acceptance.

## Product direction

- Cover all eligible Binance Spot and USDⓈ-M Futures instruments, subject to trading rules, liquidity, known fees, data quality and the host's resource budget.
- Combine technical indicators, candlestick patterns, Smart Money Concepts (SMC), market structure, volume, volatility, order books, market regimes, crypto news and relevant public social statements. Evaluate these inputs as timestamped evidence.
- Use a modular strategy registry and require backtesting, walk-forward validation and live paper evaluation for evidence-based selection.
- Support Futures LONG/SHORT paper positions with adaptive NORMAL, MEDIUM and HIGH leverage, margin and funding accounting, liquidation protection and mandatory stop-losses.
- Show separate Spot and Futures ledgers, live P&L, detailed position management and combined portfolio risk. Position capacity follows risk limits, market conditions and measured resource limits.
- Keep Development and Production in separate folders. Use versioned releases, consistent backups and a verified rollback procedure before deployment.

The [project master](docs/PROJECT_MASTER.md) defines the product and evidence levels. The [roadmap](docs/DEVELOPMENT_ROADMAP.md#binance-product-roadmap) and [handoff](docs/CURRENT_HANDOFF.md) record the next implementation task.

## Trading Terminal fixture preview

**One local application** serves the dashboard, API and optional Spot and Futures engines on `127.0.0.1:5173`. Use the unified sidebar for Home, Markets, Spot, Futures, Positions, Strategies, News, Backtesting, Performance, Risk Management and Settings. Theme selection is available in the header and Settings.

For a DEMO DATA preview, use the same launcher with `-Preview`. It disables both paper profiles and automation, rejects direct lifecycle controls and opens no financial ledger. The default launcher serves the fixture terminal until a paper profile is explicitly configured. [Windows launcher](docs/CENTRAL_APPLICATION_RUNBOOK.md)

```powershell
.\scripts\Start-Arbix.ps1 -Preview
```

Open [Home](http://127.0.0.1:5173/) or [Positions](http://127.0.0.1:5173/positions). Press **Enter** in the launcher terminal to close the session. Demo balances and positions are simulated and do not populate persisted trade statistics. Prepare a matching dashboard bundle separately when the published bundle is missing or stale. The launcher reuses a verified bundle and performs no build. [Verification](docs/archive/TESTING_AND_ACCEPTANCE.md#central-application-consolidation)

Development and Production staging use the same verified dashboard bundle. Archived inspection exports, previous migration definitions and old receipts remain available for evidence and rollback review. [Bundle preparation](docs/CENTRAL_APPLICATION_RUNBOOK.md#prepare-and-launch) · [Repository migration](docs/archive/REPOSITORY_MIGRATION.md)

### Markets catalogue preview

Open [Markets](http://127.0.0.1:5173/markets) in that same demo session. Search **SOL** to compare Spot and USDⓈ-M entries, then select either instrument to inspect its chart, timeframe, data freshness, liquidity, spread and depth. Select **Rejected** to inspect fee, liquidity and rule gaps.

The product catalogue accepts an offline snapshot via `ARBIX_BINANCE_CATALOGUE_PATH`. It displays **CACHED DATA** for that input, **DEMO DATA** for fixtures, and **UNAVAILABLE** for a missing or unusable snapshot. Eligible means the supplied record passed catalogue screening. It confers no execution admission. [Snapshot format and rule sources](docs/architecture.md#offline-binance-instrument-catalogue)

## Binance Spot paper profile

The opt-in Windows Spot paper profile uses a separate SQLite ledger, Binance public Spot books and reviewed strategy approvals. Home counts each fully closed position once on its UTC exit day. Breakeven positions count toward the denominator of win rate. Spot realized net P&L includes the fee-net portion of every persisted exit fill that day, including partial exits. Position marks and unrealized P&L show freshness separately.

Select a persisted position for on-demand Binance OHLCV, its protection levels, and up to 12 durable exit markers. The active Futures paper profile distinguishes the mark from executable bid or ask. Use **Refresh chart** for another snapshot after the cache ages. [Binance Spot market data](https://developers.binance.com/docs/binance-spot-api-docs/rest-api/market-data-endpoints) · [Binance USDⓈ-M Futures market data](https://developers.binance.com/en/docs/catalog/core-trading-derivatives-trading-usd-s-m-futures/api/rest-api/market-data)

### Binance Futures paper profile

Futures stays disabled by default. An enabled profile requires its own ledger and reviewed local manifest. The combined Spot and Futures allocation must fit the USD 50 paper ceiling. **Start Session**, **Stop New Entries** and **Emergency Stop** control both configured profiles. Home shows recorded equity history, settled UTC activity, open positions and conditional paper intents. [Unified session procedure](docs/TRADING_SESSION_RUNBOOK.md) · [Futures operating procedure](docs/FUTURES_PAPER_RUNBOOK.md)

Use a new PowerShell terminal from the checkout root after closing the earlier launcher and verifying the dashboard. The following opens an empty, isolated Development Spot paper ledger while the engine is STOPPED and automation is off. [Verify or prepare the dashboard](docs/CENTRAL_APPLICATION_RUNBOOK.md#prepare-and-launch)

```powershell
$env:ARBIX_SPOT_PAPER = '1'
$env:ARBIX_SPOT_PAPER_AUTOMATION = '0'
$env:ARBIX_SPOT_PAPER_DB = Join-Path $PWD.Path ('tmp\spot-paper-' + [guid]::NewGuid().ToString('N') + '\spot.sqlite')
$env:ARBIX_SPOT_FEES = 'standard-estimate'
.\scripts\Start-Arbix.ps1
```

Open [Trading Terminal](http://127.0.0.1:5173/) or [Positions](http://127.0.0.1:5173/positions). To inspect an existing Spot ledger in read-only mode, close the STOPPED launcher with Enter, keep the same paper database path, set `$env:ARBIX_READ_ONLY_PREVIEW = '1'` and run the same launcher without `-Preview`. This profile requires an existing ledger and disables Spot lifecycle mutations and chart requests to Binance. For a demo without a financial ledger, use [the same launcher with preview mode](#trading-terminal-fixture-preview).

Only a separately supervised Spot session should set `ARBIX_SPOT_PAPER_AUTOMATION=1` with the preview flag unset. Start is explicit and requires a current strategy approval and catalogue evidence. Use one or two base symbols in `ARBIX_MARKET_SYMBOLS` with matching fees. **Stop New Entries** drains existing positions through guarded exits. An off-grid or below-minimum remainder stays in the ledger for explicit **Reconcile and Drain** and blocks reset. [Fee configuration](docs/SPOT_FEE_CONFIGURATION.md) · [Unified session procedure](docs/TRADING_SESSION_RUNBOOK.md)

## Acceptance and historical evidence

The separate continuous guarded research profile uses existing paper execution with confirmed price action, source-attributed news and separate Development ledgers. It has focused offline verification. [Continuous guarded research](docs/TRADING_SESSION_RUNBOOK.md#continuous-guarded-paper-research)

The opt-in continuous approved-paper profile refreshes Binance public evidence during an operator-started session. It supports timed or manual Stop and runs through the existing approved executors and USD 50 combined cap. Supervised acceptance is pending. [Continuous paper procedure](docs/TRADING_SESSION_RUNBOOK.md#continuous-approved-paper)

Development has an opt-in integrated guarded research profile with separate Spot and Futures ledgers, the existing combined USD 50 ceiling, one shared entry and resource-aware Stop. The profile is offline verified. Follow the reviewed input and manual Start procedure for a supervised run. [Integrated research runbook](docs/TRADING_SESSION_RUNBOOK.md#integrated-guarded-spot-and-futures-research)

The verified dashboard shows demo equity history, positions and scenario levels explicitly labeled **DEMO DATA**. Paper mode uses recorded equity, persisted UTC statistics and guarded position decisions. A self-contained Windows release candidate has a verified manifest and a read-only browser smoke test. Supervised paper, live exchange acceptance and a populated-state rollback drill remain open. [Production procedure](docs/PRODUCTION_RELEASE_RUNBOOK.md) · [Supervised paper procedure](docs/TRADING_SESSION_RUNBOOK.md#bounded-supervised-paper-validation)

The terminal, guarded Spot and Futures paper workflows, combined risk admission and confirmation-time strategy replay have offline evidence. The research workspace adds six rules, directional decision evidence, Global Crypto & Technology Intelligence and held-out and walk-forward comparisons. It runs with both paper profiles disabled and needs independently reviewed inputs for meaningful results. Supervised public-data acceptance, validated strategy performance, live execution infrastructure and Production deployment remain pending. The USD 50 paper hard cap, emergency Stop and durable recovery apply. [Research workspace](docs/RESEARCH_WORKSPACE.md) · [Global news setup](docs/RESEARCH_WORKSPACE.md#global-crypto--technology-intelligence) · [Safety](docs/SAFETY_INVARIANTS.md) · [Acceptance](docs/TESTING_AND_ACCEPTANCE.md)

Home presents the combined portfolio summary. Spot and Futures each show their own positions, recorded fills, performance and retained equity. Settings can tighten paper admission for a stopped, flat Development profile and records each policy revision in the existing ledger. The read-only preview shows clearly labeled demo values. The separate opt-in Binance account reader can display actual balances using a dedicated key with no trading permissions. Planning allocations require fresh verified availability and stay separate from paper capital. [Operator settings](docs/TRADING_SESSION_RUNBOOK.md#development-operator-paper-policy) · [Local credential configuration](docs/BINANCE_READ_ONLY_ACCOUNT.md)

Historical evidence and recovery checkpoints are available in the archive. Use the current runbooks above for Development and Production. [Historical archive](docs/archive/README.md)
