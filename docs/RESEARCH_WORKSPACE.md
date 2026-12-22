# Strategy research workspace

The Binance-only terminal exposes **Markets**, **Strategies**, **News**, **Backtesting** and **Performance** on the existing loopback origin. Home shows a small subset of those decisions, affected instruments and run summaries. Indicators, SMC and position charts continue to use the shared market-data path. Results from recorded inputs are simulations. Results from fixtures carry **DEMO DATA**. Strategy evaluation has offline evidence. Market-wide coverage, public publisher availability, fill-model accuracy and supervised paper performance still require independent evidence.

## Run a Development research session

1. Close any existing session using its original launcher. Verify the dashboard bundle against this checkout using the central runbook. Use the same launcher and port `5173`. Use `-Preview` for read-only demo inspection. Preview disables research actions and skips the research manifest. [Canonical launcher](CENTRAL_APPLICATION_RUNBOOK.md)
2. For local replay and receipts, save an operator-reviewed configuration under your Development data directory and set `ARBIX_RESEARCH_CONFIG` to its absolute path before launch. Launch without `-Preview` with both paper profiles and both automation flags set to `0`. Leave `ARBIX_MARKET_INTELLIGENCE_PUBLIC` unset for offline work. This profile needs no financial ledger, exchange connection or order permissions. Use absolute paths in the manifest. Keep data and receipts out of commits.
3. Use **Refresh sources** in News to load approved receipts. Use **Screen next batch** in Markets to rotate through eligible catalogue pages and refresh conditional decisions. The screen takes one catalogue candidate and up to one rotating open-position priority per call, one call per second at most. Selected-instrument views remain advisory. Without fresh executable-depth and closed-candle evidence the strategy abstains. To research the full available universe, supply a reviewed `ARBIX_BINANCE_CATALOGUE_PATH` snapshot. The separately opt-in public market intelligence reader is needed for fresh unenrolled market evidence and uses the existing bounded request budget. [Catalogue format](architecture.md#offline-binance-instrument-catalogue)
4. Select the registered strategy, input dataset and simulated capital in **Backtesting**. The dataset fixes the timeframe and chronological split. Use **Cancel replay** to stop the job. Check the split, starting capital, dataset and news fingerprints in **Replay inputs** and compare the held-out and walk-forward results. Retain the matching inputs and reported fingerprints for reproducibility. Completed comparisons remain in process memory for the session, with a 12-run limit.

Example launch from the checkout root after verifying the bundle. Replace the manifest path with the reviewed local file.

```powershell
$env:ARBIX_RESEARCH_CONFIG = (Resolve-Path 'tmp/research/workspace.json').Path
$env:ARBIX_SPOT_PAPER = '0'
$env:ARBIX_FUTURES_PAPER = '0'
$env:ARBIX_SPOT_PAPER_AUTOMATION = '0'
$env:ARBIX_FUTURES_PAPER_AUTOMATION = '0'
Remove-Item Env:ARBIX_READ_ONLY_PREVIEW -ErrorAction SilentlyContinue
Remove-Item Env:ARBIX_MARKET_INTELLIGENCE_PUBLIC -ErrorAction SilentlyContinue
.\scripts\Start-Arbix.ps1
```

Press **Enter** in the original terminal to close the session. Wait for `ArbiX API closed. No paper ledger was opened.`

## Workspace manifest and news

The version 1 workspace JSON accepts `datasetFile`, `newsSources`, `allowRemoteNews` and `spotApprovals`. The manifest limit is 256 KiB. Remote news defaults to off. Omit fields for inputs you do not have. An offline manifest can start with the following shape.

```json
{
  "version": 1,
  "datasetFile": "D:/Development/arbix-data/replay.json",
  "allowRemoteNews": false,
  "newsSources": []
}
```

Each source declares `id`, `publisher`, `origin` (the reviewed first-party HTTPS origin), and `kind` (`news`, `announcement` or `statement`). Supply a local `file` or a configured HTTPS `feed`. For a statement, also require `speaker` and an exact reviewed first-party `accountPath` ending in a slash. Relevant Donald Trump and Elon Musk statements can be recorded as reviewed receipts under their approved first-party paths. The application has no social scraper or credential integration. The source must provide a verifiable original, even when a third party alerted the operator to it. [Official White House statements](https://www.whitehouse.gov/briefings-statements/)

For a first-party publication RSS feed declare `rssTopics` as a list of `{ "phrase", "instruments" }` objects, where `instruments` contains product-qualified IDs such as `binance:spot:SOLUSDT` and `binance:usdm:SOLUSDT`. The feed and article URLs must match the configured origin. RSS sentiment stays unavailable. Choose explicit phrases and affected instruments. Use only the publication's documented feeds. [SEC press release and RSS directory](https://www.sec.gov/newsroom/press-releases)

A normalized receipt file has `version: 1` and an `events` array. Each event includes `title`, original `url`, `publishedAt`, `observedAt`, `verifiedAt`, `verified: true`, an auditable `verificationRef`, scoped `instruments` and `relevance` (`direct` or `market-wide`). Millisecond UTC timestamps must be ordered. Optional `sentiment` is `positive`, `negative`, `neutral` or `mixed`, with `uncertainty` of `low`, `medium`, `high` or `unknown`. Preserve unavailable sentiment where a source or reviewer cannot support it. First-party remote entries become visible to replay at retrieval time. Reviewed local receipts become visible at their recorded verification time. Strategy context requires publication within 24 hours of the decision. Individual stale, future or unverified receipts do not authorize a decision.

The app reads at most 12 configured sources sequentially, at most 384 KiB per source and at most once per minute on explicit request. It retains a shared bounded history of 1,000 deduplicated receipts with up to 25 current dashboard rows. Source failures appear as unavailable. Verified adverse evidence with low or medium uncertainty can suppress or invalidate a qualifying rule. Positive or unclassified items cannot create an entry.

## Recorded replay inputs

The input file is an object with `version: 1` and `datasets`. Each dataset needs `id`, `source` (`recorded` for verified captures or `fixture` for demos), `instrumentId`, one of the eight terminal `interval` values, a `bars` array and a declared `trainPercent` from 50 to 80 (default 70). Size, fee and execution assumptions are required.

| Field | Meaning |
| --- | --- |
| `bars` | 60–1,200 ordered closed candles with exchange-aligned `time`, `closeTime` and recorded `availableAt`. OHLCV fields are decimal strings. A candle becomes available after its UTC close and may arrive late. |
| `book` inside a bar | Optional observed and available timestamps, increasing `updateId`, and `bids` and `asks`, up to 20 sorted pairs of decimal-string price and quantity per side. Use `null` for an absent book. Crossed, missing and stale books cannot fill. |
| `context` | Optional object with the same `instrumentId`, a higher `interval` and ordered candle-only `bars` with recorded availability. |
| `fees`, `slippageBps`, `step`, `minimum`, `minNotional` | Decimal strings for per-side quote-valued taker rates (`fees.buy` and `fees.sell`), adverse slippage beyond depth-weighted fill, quantity step, base minimum and quote minimum. Preserve the documented source and scope of these inputs with the original capture. |
| Futures `leverage`, `maintenanceRate` | Declared isolated replay leverage from 1 to 6 and the applicable maintenance rate as a decimal string. Runtime adaptive leverage admission is separate. |
| Futures `mark`, `fundingSchedule`, `funding` | Per-bar `mark` has `price`, `observedAt` and `availableAt`. The schedule has `anchor` and `intervalMs`. Settled receipts have `at`, `availableAt`, `rate` and `mark`. Missing required evidence can leave a simulated position unresolved. |

Replay processes one bounded job with no standalone worker. Each run uses a fixed strategy version and fixed split. Three chronological walk-forward tests start flat and use earlier data for indicator warm-up. An entry uses only later recorded depth within the next contiguous bar. A Futures fill needs depth observed at or after the required mark or funding receipt. The simulator applies estimated quote-valued fees, depth, additional slippage, grid and notional limits, and approximate isolated funding and liquidation. It uses at most one modeled position and 50 USDT of notional per entry. It cannot reconstruct exchange queue priority, intrabar path, forecast funding, fee-token settlement, or account-exact liquidation. An unresolved final position does not get a fictitious fill. Metrics show realized simulated results, sampled drawdown and separately identified unresolved exposure. No replay output changes a financial ledger.

## Paper review boundary

Only the canonical screen can supply a research frame to either paper runtime. An explicitly RUNNING paper session advances that bounded screen automatically. A new session clears previous admission frames. Display-only market queries, demo data, stale inputs, and replay jobs cannot arm entries. An entry still needs independently enabled paper automation, explicit Start, an eligible fresh catalogue row, an executable book and current product and portfolio admission. Durable protective exits remain active without the research frame. [Trading session procedure](TRADING_SESSION_RUNBOOK.md)

A separately reviewed Spot authorization in `spotApprovals` identifies the `instrumentId`, `strategy`, `version: "1"`, `interval: "1m"`, `approved: true`, UTC `expiresAt`, review reference `evidence`, and supplied `heldOutTrades`, `heldOutNet`, `paperTrades` and `paperNet`. The validator requires at least ten held-out and five paper trades with separately positive net outcomes. These are operator attestations. Keep the underlying evidence for independent approval. Each confirmed setup can be consumed only once per scoped strategy. An expired authorization does not fall back to the experimental strategy for the instrument. Futures research is an explicit reviewed plan using a strategy such as `research:breakout@1`, subject to the existing plan, side, leverage, stop, target and hold-time controls. Research results never promote a strategy automatically.
