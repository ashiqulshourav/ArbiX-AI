# Strategy research workspace

The Binance-only terminal exposes **Markets**, **Strategies**, **News**, **Backtesting** and **Performance** on the existing loopback origin. Home shows a small subset of those decisions, affected instruments and run summaries. Indicators, SMC and position charts continue to use the shared market-data path. Results from recorded inputs are simulations. Results from fixtures carry **DEMO DATA**. Strategy evaluation has offline evidence. Market-wide coverage, public publisher availability, fill-model accuracy and supervised paper performance still require independent evidence.

## Pattern shadow research

Use the [standalone research launcher](PRODUCTION_RELEASE_RUNBOOK.md#rc21-public-pattern-shadow). Default examples are XRPUSDT Spot and STRKUSDT Futures. Each needs fresh eligible catalogue evidence. The sampler warms the shared 1D, 4H, 1H, 15m, 5m and 1m caches incrementally and derives UTC 3m buckets from closed minutes. Allow several passes for warmup. A missing frame is explicit. The sampler visits up to two symbols serially with a four-second pause between passes. CPU and RAM guards apply.

Each candidate count represents observations with at least one qualifying plan for that side. Repeated observations can describe the same setup. The two variants evaluate the same seven strategy rules at 15m and 5m plus the fast 1m surge rule. Both use observed structural levels and require a later, distinct executable book inside the original validity window, capped at 15 seconds. The assisted comparison requires aligned 1m and 3m evidence and vetoes an opposing confirmation when same-side support is absent. Neutral evidence remains eligible. The tape records directional movement separately from pattern agreement. Spot SELL stays inventory-only.

The study models one hypothetical holding per symbol, direction and variant, with a 12 USDT Spot or 20 USDT Futures quote limit. It uses taker estimates, walked depth, 3 bps adverse execution stress per leg, legal lots, the established stressed-loss and net reward gates, and a 90-second observation horizon. The exit uses a later executable book after an observed trigger or time limit. A scheduled funding event inside the horizon and safety buffer blocks a Futures entry. A gap across a funding event leaves the outcome unresolved. Reported expectancy uses modeled closes only. Financial settlement, wallet performance, strategy review and exchange acceptance are separate.

Each UUID tape in `state/pattern-shadow-research` contains newline-delimited JSON with initial and incremental closed candles, up to five levels per book side, rules, fee sources, available mark and funding observations, causal structure, levels, conditions, rejections and modeled outcomes. Replay observations in file order using the same policy version. An interrupted tape may lack a stop record. Keep it as incomplete evidence. Capture ends at the first of operator Stop, configured duration, a resource stop, 240 distinct observations or the 12 MiB file bound. Archive completed files before exceeding 24 tapes. The launcher preserves existing evidence.

## Frozen held-out validation snapshot

Use the saved December 31 depth-backed snapshot for an offline evidence review. The existing validation loader reads it from the following local setting.

```powershell
$env:ARBIX_RESEARCH_VALIDATION_PATH = (Resolve-Path 'tmp/timeline-held-out-20261231/validation-index.json').Path
```

The snapshot captures every predeclared historical window from `tmp/guarded-spot-holdout-20261223`. It records file hashes and keeps historical replay and shadow results separate. It includes 13 historical windows across BTC, ETH, SOL and XRP Spot at 1m. The largest held-out group is six closes. Keep approval review and its existing sample thresholds independent. Configured replays write a UUID receipt beside the research manifest in `replay-sessions`. Shadow records its session receipts under the shadow folder's `sessions` directory and tags new tape rows with the same ID. Saved tapes and reports retain their original provenance.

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

## Momentum Surge research

**Momentum Surge & High-Volume Breakout v1** is available in the Development research workspace and Backtesting. Add `"surgeThresholdsPercent": [10, 20, 30, 45]` to the version 1 JSON selected by `ARBIX_RESEARCH_CONFIG` to include a 45% tier. The default tiers are 10%, 20% and 30%. The manifest accepts one to eight distinct percentages from 1 to 10,000. A decision reports the highest qualifying tier and records the effective thresholds in replay receipts.

The separate experimental fast variant uses a closed 1m entry clock, rolling 1m, 3m and 5m windows, and a volatility- and spread-dependent threshold. Standalone rc.19 selects it for one launch with `-CohortGuardedResearch -FastEntryResearch`. The workspace JSON can also set `"fastVolumeResearch": true` for experimental continuous research. Neither selection grants strategy approval. [Evidence](TESTING_AND_ACCEPTANCE.md#rc19-capital-screened-fast-entry-replay)

Set `"patternResearch": true` in the Development workspace JSON to record closed-candle chart and SMC evidence in the experimental continuous decision timeline. Its default is off. The option uses existing cached market data and leaves admission and exits under the established strategy rules. [Pattern matrix and rules](PATTERN_RESEARCH.md)

The detector uses rolling 1m, 5m and 15m open-to-close moves from the same 45 contiguous closed minutes. Each window uses the preceding 30 minutes as its range and per-minute volume baseline. A setup must close through the baseline range, reach twice its normal volume rate, and show at least 10,000 USDT of conservative turnover using each candle's low multiplied by its base volume. Wick-only breaches and moves that reverse or give back over a quarter of their excursion are rejected. Depth must be observed at or after the close. The book needs a sample worth at least 5 USDT, approximately 100 USDT of visible depth per side at top prices, a spread at most 20 bps, at most 15 bps of sampled slippage per leg, and at most 40 bps combined spread and slippage. A direction also needs at least 0.10 directional imbalance and an executable quote within 40 bps of the close that still holds the breakout level.

Offline replay needs a 1m dataset with recorded depth. A higher-timeframe candle cannot supply missing minute evidence. Spot downside is inventory-only. Futures directions are independent and any modeled economics still require the existing fee and funding evidence. The strategy is research-only and does not enter the six-strategy guarded execution, shadow or frozen validation cohort. Observed and fixture results remain separate. [Verification](TESTING_AND_ACCEPTANCE.md#momentum-surge-and-paper-entry-pause)

## Workspace manifest and news

The version 1 workspace JSON accepts `datasetFile`, `newsSources`, `globalNews`, `allowRemoteNews`, `refreshNewsOnScreen`, `spotApprovals` and `surgeThresholdsPercent`. The manifest limit is 256 KiB. Remote news and screener-triggered refresh default to off. Omit fields for inputs you do not have. An offline manifest can start with the following shape.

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

The app accepts at most 32 configured sources and rotates through up to four per refresh. A remote source has a five-minute cooldown, conditional requests where validators are available, and a five-second timeout. The normal response or receipt limit is 384 KiB. NVIDIA has a measured feed size above that limit and a fixed 576 KiB budget. The app retains 1,000 deduplicated receipts with up to 25 current dashboard rows. Source failures appear as unavailable. The adverse-news rule uses reviewed receipts configured directly in the research manifest, outside the Global News registry. Global intelligence is advisory.

### Global Crypto & Technology Intelligence

Add a `globalNews` block to the reviewed Development manifest. Select only useful sources. The [source registry](../apps/market-engine/src/research/global-news-registry.ts) lists all 30 IDs, recognized origins and optional author or publication paths. It includes technology and semiconductor newsrooms, exchanges, protocol releases, institutions and payment companies, central banks and regulators, security research, a reputable publisher and named public accounts.

```json
{
  "version": 1,
  "allowRemoteNews": true,
  "globalNews": {
    "sources": ["federal-reserve", "aws", "nvidia", "binance", "ethereum", "vitalik"],
    "receiptDirectory": "D:/Development/arbix-data/news-inbox"
  }
}
```

Open **News → Refresh sources** to request one batch. For news context during an operator-requested market scan, set `refreshNewsOnScreen` to `true`. The same bounded news batch runs before each eligible manual screener request, subject to the existing shared one-minute refresh throttle and the per-publisher cooldown. There is no news polling thread or feed enrollment. A covered feed reaching HTTP 200 can have zero in-scope current events.

For Binance, protocol teams, public accounts and other reviewed sources, create `<source-id>.json` in the absolute `receiptDirectory` using the receipt schema above. Record the original URL and an auditable verification reference. For a reviewed impact estimate, include `likelyImpact` and its uncertainty. Omit unknown estimates. Validate authorship and relevance before marking a receipt verified. Preserve the distinction between a claim from an attributed publisher and corroborated fact. Binance's documented announcement WebSocket requires account credentials, so this profile uses reviewed announcement URLs. [Binance announcements documentation](https://developers.binance.com/zh-CN/docs/products/announcements/general-info)

The News view reports observed raw returns only when the existing market reader has contiguous recorded 1m candles from the last pre-publication close through the five-minute post-publication measurement. It shows the affected asset, measurement times and the signed change in basis points. The calculation makes no directional or causal claim. [Event-study methodology](https://www.bu.edu/econ/files/2011/01/MacKinlay-1996-Event-Studies-in-Economics-and-Finance.pdf)

### Compare experimental breakout with the baseline

Declare the instrument, independent UTC window, rule version and cost assumptions before replay. Do not change the component parameters after seeing held-out results. Breakout v2 adds directional EMA alignment and a quarter-ATR range break with the same v1 exit logic and volume gate. Record an unavailable archive as missing. Keep results separate from the approval index. Review held-out trades and fold counts before considering a distinct forward trial. Existing shadow tapes may be replayed for a diagnostic comparison and keep their original provenance. [Freqtrade look-ahead guidance](https://www.freqtrade.io/en/stable/lookahead-analysis/) · [Backtest-overfitting research](https://escholarship.org/uc/item/4w1110bb)

From `apps/market-engine`, use a new output folder containing its original `archive-inputs` receipt and a separately obtained matching depth archive. Omit the optional environment variable to skip the read-only saved shadow diagnostic. The comparison emits a separate report and leaves the original tapes and index intact.

```powershell
$env:ARBIX_BREAKOUT_COMPARISON_SHADOW_FOLDER = '../../tmp/operator-shadow'
node --import tsx src/research/shadow-paper-cli.ts compare-breakout ../../tmp/unified-intelligence-20261223 BTCUSDT 2026-08-01 ../../tmp/unified-intelligence-20261223/BTCUSDT-book5-2026-08-01.csv.gz
Remove-Item Env:ARBIX_BREAKOUT_COMPARISON_SHADOW_FOLDER
```

The saved comparison already exists for this example. Use the saved report when reviewing this run. The CLI refuses to replace it.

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

## Isolated ETH/USDT shadow research

Run the separate Development CLI from the checkout root. Choose a new folder under `tmp` for each research window. The CLI uses neither the application nor either paper ledger. It has no credential configuration, execution transport, promotion output or worker. Each of the six fixed v1 rules is an independent 20 USDT counterfactual with at most one open simulated position. The model uses captured depth, the shared quantity grid, venue size bounds, 3 bps modeled adverse slippage and a quote-valued 0.10% taker estimate per leg. Account fees, fee-token rounding, true fill outcomes and persistent execution protections remain outside this model. [Published Binance fees](https://www.binance.com/en/fee/trading)

```powershell
Set-Location apps/market-engine
$research = '../../tmp/ethusdt-shadow-research-next'
node --import tsx src/research/shadow-paper-cli.ts capture-history $research
node --import tsx src/research/shadow-paper-cli.ts historical $research
# Run once after each newly closed UTC minute selected for forward observation.
node --import tsx src/research/shadow-paper-cli.ts capture-shadow $research
node --import tsx src/research/shadow-paper-cli.ts shadow $research
```

History captures 480 closed Spot candles plus public rules with two sequential GETs. It uses modeled availability at the candle close boundary. Historical candles have no book values, so the six held-out evaluations and three walk-forward folds abstain from fills. A zero-trade result supplies no profitability evidence. [Binance Spot public data](https://github.com/binance/binance-public-data) · [Binance public REST market data](https://developers.binance.com/docs/binance-spot-api-docs/rest-api/market-data-endpoints)

Each explicit forward capture performs three sequential public GETs for rules, the newly closed candle and 20 levels per side, with a receipt timestamp and a book update ID. Start with the first minute after the last historical candle. A gap blocks new setups until the candle window becomes contiguous again. A held position can still use fresh depth for sampled protection or a time-based exit. No missed interval can establish what happened intraminute. The maximum holding period uses elapsed candle time, and a strategy/time-based exit needs later depth.

Continue sessions in the same folder and with the same symbol. Saved receipts form the durable journal. The `shadow` command reconstructs the positions, verifies any existing report for that receipt set, and atomically publishes `shadow-latest.json`. It never submits an order. The folder accepts at most 60 forward receipts. Keep unresolved evidence at the limit for explicit review before rotating the tape. NTFS hard links provide exclusive atomic publication for new receipts and reports.

The simulator records actual observed market inputs and hypothetical decisions, fills and fees. Only later eligible depth can fill an entry. Missing fills and unresolved shadow positions stay visible. Reported simulated outcomes require independent review before anyone considers them part of a supporting evidence package. The held-out and paper approval thresholds remain unchanged.

### Historical depth and other Binance Spot instruments

Pass an explicit Binance USDT symbol as the third argument and keep a separate folder per instrument. Public trading status and normalized Binance rules must pass. Depth and 20 USDT modeled capital can still make a trade ineligible. This research scope has no effect on the live or guarded paper symbol configuration.

```powershell
# From apps/market-engine, with the verified sample already saved locally.
$archive = '../../tmp/binance-depth-research-20261223'
node --import tsx src/research/shadow-paper-cli.ts archive-inputs $archive ETHUSDT 2026-12-01
node --import tsx src/research/shadow-paper-cli.ts archive $archive ETHUSDT 2026-12-01 "$archive/ETHUSDT-book5-2026-12-01.csv.gz"
```

`archive-inputs` captures matching candles and current rule evidence with two public GETs. Use it once per new date and instrument. `archive` operates offline on the saved inputs and a provider CSV.gz of at most 26 MB and reads up to 500,000 rows. The fixed UTC 00:00–03:00 candle window uses the first five-level snapshot arriving at least 2 ms and less than 12 seconds after each close boundary. Candle availability is modeled. Historical book ordering comes from the recorder's receipt time and source row number. The first 70% is training and 54 bars are held out per instrument. Archive outcomes use the same fee and slippage assumptions, with current trading rules applied retrospectively. Account rates, historical exchange rules, missed intraminute paths and actual executions remain unverified. [Archive provider and timestamps](https://docs.tardis.dev/historical-data-details/binance) · [CSV schema](https://docs.tardis.dev/downloadable-csv-files/data-types#book_snapshot_5)

### Save a validation batch and open the Strategies preview

Declare the instruments and report paths in `validation-plan.json` before inspecting outcomes. A version 1 plan contains `instruments` with product-qualified Spot IDs, `historical` with `instrumentId`, UTC `day` and relative report `path`, and `shadow` with `instrumentId` and relative `path` to each session's `shadow-latest.json`. Include every planned window. The index counts missing files, rejects inconsistent scope, duplicate fingerprints and overlapping same-instrument windows, and takes only one report from each shadow tape. An open shadow's costs stay outside closed expectancy. The priority score requires at least two held-out windows, ten closed trades, positive aggregate net and resolved held-out exposure. It divides closed net expectancy by worst sampled window drawdown with a 0.01 USDT floor. This only orders research for review.

From the checkout root, use the saved Development plan and a current verified dashboard bundle. [Bundle verification](CENTRAL_APPLICATION_RUNBOOK.md#prepare-and-launch)

```powershell
Push-Location apps/market-engine
node --import tsx src/research/shadow-paper-cli.ts index ../../tmp/final-strategy-plan
Pop-Location
$env:ARBIX_RESEARCH_VALIDATION_PATH = (Resolve-Path 'tmp/final-strategy-plan/validation-index.json').Path
.\scripts\Start-Arbix.ps1 -Preview
```

Open [Strategies](http://127.0.0.1:5173/strategies). The terminal reads the snapshot once on startup. Reindex offline and restart the preview to display a later batch. The configured research manifest, when present, can supply a read-only approval projection in preview. Preview has no trading control or financial ledger. Press **Enter** in the original launcher to close it. The index does not write the approval manifest. The existing approval parser, catalogue gate and runtime controls continue to govern admission.

### Run and resume shadow research from the dashboard

Use a dedicated Development launch and close the previous 5173 launcher first. Verify the current checkout bundle with the preparation command's `--verify` option. If stale, run the documented preparation once after the old launcher releases its checkout lock. Run the profile commands from the checkout root. [Bundle preparation](CENTRAL_APPLICATION_RUNBOOK.md#prepare-and-launch)

```powershell
$env:ARBIX_SPOT_PAPER = '0'
$env:ARBIX_FUTURES_PAPER = '0'
$env:ARBIX_SPOT_PAPER_AUTOMATION = '0'
$env:ARBIX_FUTURES_PAPER_AUTOMATION = '0'
$env:ARBIX_LIVE_TRADING = '0'
Remove-Item Env:ARBIX_READ_ONLY_PREVIEW -ErrorAction SilentlyContinue
$env:ARBIX_RESEARCH_SHADOW_DIR = Join-Path (Get-Location).Path 'tmp\operator-shadow'
$env:ARBIX_RESEARCH_VALIDATION_PATH = (Resolve-Path 'tmp/final-strategy-plan/validation-index.json').Path
.\scripts\Start-Arbix.ps1
```

1. Open [Strategies](http://127.0.0.1:5173/strategies) or [Backtesting](http://127.0.0.1:5173/backtesting). The **Forward shadow research** section starts idle. **Start shadow** is independent of the trading controls. The historical index is optional. Remove its environment variable if there is no saved file.
2. Leave the default preselected **BTCUSDT, SOLUSDT, XRPUSDT** or enter one to three unique Binance Spot USDT symbols. Choose 1–30 minutes. The default is four. Choose **Start shadow** once. The bounded public screen requires current tradable Spot rules and at least 10 million USDT in recent 24h quote volume. Each qualifying symbol is sampled serially using closed 1m candles and fresh depth through the existing reader. During longer sessions, rule and liquidity evidence refreshes before the existing expiry. A failed refresh pauses observations until the next scheduled check. Each new observation retains its applicable quantity and notional bounds. [Binance Spot rules](https://developers.binance.com/en/docs/catalog/core-trading-spot-trading/api/rest-api/general#exchange-information) · [Binance Spot ticker and depth](https://developers.binance.com/en/docs/catalog/core-trading-spot-trading/api/rest-api/market)
3. Review **Result strategy**, which defaults to breakout. Every valid observation evaluates all six v1 strategies, including SMC. The latest conditional levels and rejection reasons belong to their recorded observations. Home, Strategies and Positions show a separate **SHADOW** panel. Select an open position in Positions for the recorded 1m chart and entry, SL and TP overlays. Bid, estimated net if the remainder were liquidated and distances to targets are based on the last recorded book. Stale bid labels identify older samples. Drawdown is sampled, and a missing observation does not create a synthetic fill.
4. Choose **Stop shadow** or wait for the timer. Stop cancels public reads, blocks new samples and preserves existing simulations. It never forces an exit. When the status is **stopped** or **failed**, press **Enter** in the original launcher to close the API. To resume, use the same directory, select the same instruments and click **Start shadow** explicitly. Open positions and closed results replay from the saved tape. A pending entry from the previous session is discarded. After any gap, closed candles newly received at resume can warm up the indicators. They supply no past depth or synthetic fills.

Each observation and its original depth, rule receipt time and session boundary publish atomically to a separate instrument tape. Existing CLI reports remain in the preserved validation directory. Keep all results and sampled gaps when comparing periods. Limits are eight tapes per workspace and 120 observations per tape. After observation 100, subsequent snapshots only manage existing simulations. At the hard limit, retain the tape and review any unresolved position before opening a new research workspace.

At launch, the configured `validation-index.json` is rebuilt in memory from any adjoining `validation-plan.json`, without modifying its reports. The latest saved tape is projected after each observation. Progress is scoped to instrument, v1 strategy and 1m timeframe. Archived and dashboard shadow counts combine only when their ranges establish separation. The dashboard shows shadow closes independently from reviewed forward paper closes. Optional `spotPaperReviews` in `ARBIX_RESEARCH_CONFIG` records one operator-reviewed aggregate per scope using `instrumentId`, `strategy`, `version`, `interval`, `paperTrades`, signed `paperNet`, and an `evidence` reference. This projection cannot approve a strategy. A valid existing `spotApprovals` record can also supply reviewed metrics. A manually reviewed instrument-specific approval and fresh execution-eligible catalogue are still required for Stage 2. Historical replay and forward capture cannot run concurrently.

To continue existing simulations, keep the exact `tmp/operator-shadow` directory from the supervised run. A launch restores them in **idle**. Select their instruments and choose **Start shadow** to begin observing again. A newly recorded book can produce a protection decision. An exit based on holding time or a continuation rule uses a later observed book. Gaps produce no inferred exits.

### Review individual shadow closes and refresh eligibility

Use the reconciled batch at `tmp/shadow-evidence-review-20261223`. From the checkout root, list the individual cases, inspect the entry and exit observations, fee assumptions, gaps and `paperEvidenceEligible` verdict, then optionally record the reviewer's name and reason for a case. The dispositions are `supporting-only` and `reject`. Review receipts are immutable and bound to the case and evidence hash. Closing more observations does not change an earlier case's identity when the observation prefix is unchanged. A closed case cannot be counted twice. For a future research batch, reconcile into a new output directory to retain the original review sources.

```powershell
Push-Location apps/market-engine
node --import tsx src/research/forward-review-cli.ts list ../../tmp/shadow-evidence-review-20261223
node --import tsx src/research/forward-review-cli.ts record ../../tmp/shadow-evidence-review-20261223 '<case-id>' supporting-only '<reviewer>' '<reason>'
Pop-Location
```

The snapshot simulator has no independently reconciled guarded paper fills, received-base fee debits or intervening protection evidence. Its displayed results and review receipts cannot increase the reviewed-paper count. Use `spotPaperReviews` only for independently reviewed paper records and keep `spotApprovals` separate. The existing gate requires at least 10 held-out closes and 5 reviewed forward paper closes in the same instrument, strategy version and timeframe, separately positive aggregate net results, no unresolved held-out exposure, current operator approval and a fresh eligible catalogue.

The separately authorized BTC Spot breakout v1 profile collects forward paper evidence in its own guarded ledger. It uses the active paper runtime and fees against public books after manual Start. Export one case per position for human review after shutdown. Only independently accepted, scope-matched records can enter the standard reviewed-paper manifest. Keep acquisition, exported cases, reviewer decisions and approval records separate. [Operator and export commands](TRADING_SESSION_RUNBOOK.md#supervised-btc-guarded-paper-research)

On the next operator-controlled launch, close the existing launcher with **Enter**, then prepare the updated dashboard once using the documented checkout verification procedure. Refresh the catalogue after preparation so the evidence window is available for inspection. From the checkout root, run the following once. It makes six unsigned Binance requests and prints the immutable snapshot and receipt paths. The snapshot expires after five minutes. BTC and ETH use the existing guarded fee profile with explicit public standard estimates. SOL and XRP remain research-only under the current fee and execution resource profile. Fee estimates do not establish account-specific commissions. [Bundle preparation](CENTRAL_APPLICATION_RUNBOOK.md#prepare-and-launch) · [Spot filters](https://developers.binance.com/en/docs/products/spot/filters) · [Published regular rates](https://www.binance.com/en/fee/trading) · [Commission rules](https://developers.binance.com/en/docs/products/spot/faqs/commission_faq)

```powershell
Push-Location apps/market-engine
node --import tsx src/research/spot-catalogue-evidence-cli.ts ../../tmp/shadow-evidence-review-20261223
Pop-Location
$env:ARBIX_BINANCE_CATALOGUE_PATH = (Resolve-Path '<fresh printed spot-catalogue JSON path>').Path
```

Follow the dedicated Development profile [above](#run-and-resume-shadow-research-from-the-dashboard), substituting `tmp/shadow-evidence-review-20261223/validation-index.json` for `ARBIX_RESEARCH_VALIDATION_PATH`. The existing Strategies and Backtesting projections separate held-out closes, simulated closes, reviewed forward paper, catalogue eligibility and operator approval per instrument and strategy. Leave both trading profiles and automation off. Close any existing launcher with **Enter** before starting another.
