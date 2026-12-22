# ArbiX-AI

ArbiX-AI is a Binance-only Spot and USDⓈ-M Futures trading ecosystem under development. The current scope is a local read-only demo and opt-in Spot paper trading. Futures provides on-demand BTCUSDT and ETHUSDT market charts. Live orders and real account access are pending separate approval and acceptance.

## Product direction

- Cover all eligible Binance Spot and USDⓈ-M Futures instruments, subject to trading rules, liquidity, known fees, data quality and the host's resource budget.
- Combine technical indicators, candlestick patterns, Smart Money Concepts (SMC), market structure, volume, volatility, order books, market regimes, crypto news and relevant public social statements. Evaluate these inputs as timestamped evidence.
- Use a modular strategy registry and require backtesting, walk-forward validation and live paper evaluation for evidence-based selection.
- Support planned Futures LONG/SHORT paper positions with adaptive NORMAL, MEDIUM and HIGH leverage, margin and funding accounting, liquidation protection and mandatory stop-losses.
- Show separate Spot and Futures ledgers, live P&L, detailed position management and combined portfolio risk. Position capacity follows risk limits, market conditions and measured resource limits.
- Keep Development and Production in separate folders. Use versioned releases, consistent backups and a verified rollback procedure before deployment.

The [project master](docs/PROJECT_MASTER.md) defines the product and evidence levels. The [roadmap](docs/DEVELOPMENT_ROADMAP.md#binance-product-roadmap) and [handoff](docs/CURRENT_HANDOFF.md) record the next implementation task.

## Trading Terminal fixture preview

The Binance terminal opens at **Home**. Use its sidebar for Markets, Spot, Futures, Positions, Strategies, News, Backtesting, Performance, Risk Management, and Settings. Dark is the default theme. Change it from Settings or the header.

To inspect the navigation without launching ArbiX or preparing a build, run the dashboard-only fixture preview.

```powershell
pnpm --config.verify-deps-before-run=false --filter @arbix/dashboard dev --mode terminal-preview
```

Open [the read-only fixture preview](http://127.0.0.1:5174/). Use **Ctrl+C** in its terminal to close it. The preview serves local fixture responses, rejects mutation requests and has no upstream API proxy. Port 5173 and any existing launcher are independent of this preview.

The fixture portfolio shows separate Spot and USDⓈ-M Futures values under **DEMO DATA**. Today's trading statistics are unavailable in demo mode. Use the page field to jump within the position journal. Select a row in the virtualized [Positions preview](http://127.0.0.1:5174/positions) to see position details, switch intervals and inspect entry, exit, stop-loss and take-profit overlays. [Verification](docs/TESTING_AND_ACCEPTANCE.md#binance-terminal-ui-consolidation)

### Markets catalogue preview

From the checkout root, use the installed Vite binary to open the dedicated catalogue preview on port 5175. Stop it with **Ctrl+C** in that terminal.

```powershell
Set-Location apps/dashboard
node ./node_modules/vite/bin/vite.js --config vite.catalogue-preview.config.ts
```

Open [Markets](http://127.0.0.1:5175/markets). Search **SOL** to compare Spot and USDⓈ-M, or select **Rejected** to inspect fee, liquidity and rule gaps. This preview uses nine illustrative instruments and has no exchange, ledger or order connection. It leaves the listeners on 5173 and 5174 alone.

The product catalogue accepts an offline snapshot via `ARBIX_BINANCE_CATALOGUE_PATH`. It displays **CACHED DATA** for that input, **DEMO DATA** for fixtures, and **UNAVAILABLE** for a missing or unusable snapshot. Eligible means the supplied record passed catalogue screening. It confers no execution admission. [Snapshot format and rule sources](docs/architecture.md#offline-binance-instrument-catalogue)

## Binance Spot paper profile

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

## Acceptance and historical evidence

The terminal and guarded Spot paper workflow have offline evidence. Supervised public-data verification of this terminal and its Spot profile is pending. Futures execution, broad instrument enrollment, the research and validation pipeline, combined risk admission and production deployment are planned. The USD 50 paper hard cap, emergency Stop and durable recovery continue to apply. [Safety](docs/SAFETY_INVARIANTS.md) · [Acceptance](docs/TESTING_AND_ACCEPTANCE.md)

The cross-exchange feature and acceptance gates have been superseded for the current product. Prior PAPER-03, OPS-02 and recovery evidence remains in the [archived operator reference](docs/LEGACY_ARBITRAGE_REFERENCE.md). The current launcher does not serve the retired arbitrage product.
