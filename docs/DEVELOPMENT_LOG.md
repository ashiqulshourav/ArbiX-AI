# Development log

## 2027-01-02 | rc.24 experimental exit selection

Prepared standalone rc.24, isolated ATR variants, strategy overrides, model attribution and stressed-price protection fix. See TESTING_AND_ACCEPTANCE.md for offline scope. No market session.


## 2027-01-02 | Controlled exit benchmark

Isolated exit benchmark, scoped Futures review staging and fee attribution / launcher output fixes. See TESTING_AND_ACCEPTANCE.md. No release.


## 2027-01-02 | rc.23 reassessment

Added experimental decision attribution and reviewed-contract scheduling, separated confirmed reversals from continuation bias, and compared independent reference rules on archived books. [Verification and limits](TESTING_AND_ACCEPTANCE.md#decision-reassessment). No package or activation.

## 2027-01-02 | rc.23 Experimental Paper intervals

rc.22 already calculated range-edge rejection, sweep and directional pattern evidence. It selected only the 15m experimental frame. The optional 1m route selected Momentum Surge alone. This explains excluded timeframes, not the precise reason for every reported abstention. rc.23 independently scores closed 1m, UTC-aligned 3m from contiguous minutes, 5m and 15m. Short momentum uses the matching high-volume continuation window with live book revalidation. Higher context, structural targets, cost and portfolio gates remain mandatory. Signals and invalidation are scoped by instrument, strategy and interval. Strict entry selection is unchanged.

Working tree 0388ba6. Seven focused Vitest checks passed serially (--maxWorkers 1 --no-file-parallelism) in research.test.ts, spot-paper-runtime.test.ts and futures-paper-runtime.test.ts. With no 15m candles, a synthetic book and closed bars yielded three eligible breakout intervals. Invalidating the winner retained a different interval. The guarded Spot executor recorded a buy and sale in temporary SQLite. Separate Futures fixtures covered 3m LONG and 5m SHORT with independent reserves. These tests do not demonstrate market performance or actual exchange fills. Engine and dashboard tsc --noEmit passed. prepare-dashboard.ts verified build-jqh8lP. stage-production.ts 0.1.0-rc.23 and Start-Arbix.ps1 -Verify passed. Isolated Fastify injection with network denied at R:R 1.0 returned STOPPED, 100/100, caps 5/5/10, exposure budget 200, position cap 10, cooldown 5s, zero network attempts. No market session started.

## 2027-01-02 | rc.22 Experimental Paper Trading

Offline functional verification only. Five competing 15m variants share the guarded scanner, book revalidation and executors in each isolated cohort. The strategy IDs map breakout to breakout, mean-reversion to confirmed range boundary, smc to liquidity sweep, momentum to high-volume continuation and trend-following to top-down SMC or pattern evidence. One eligible setup per instrument competes on stressed economics. This is not a paired backtest. Strict and shadow thresholds remain unchanged. No automatic promotion or market Start. Futures Demo deferred and live locked.

Working tree 0388ba6. Serial Vitest with --maxWorkers 1 --no-file-parallelism. Scoped research.test.ts and paper-decision-timeline.test.ts checks covered the three floors, 0.01 USDT net minimum, directional evidence, signal invalidation and partial-close deduplication. The original broad support exceeded the momentum stop envelope. A confirming-bar invalidation and a valid wick fixture exercised admission without increasing the limit. Spot and Futures runtime and paper-cohort-risk fixtures passed. Both Futures sides rejected the first 2.20 price-distance fixture on stressed economics including fees and funding. Separate 2.40 fixture targets cleared that check and still required fresh revalidation. Two TradingTerminal.test.tsx rendering checks passed. Market engine and dashboard node node_modules/typescript/bin/tsc --noEmit --pretty false passed.

Canonical prepare-dashboard.ts produced build-CxhAmg. stage-production.ts 0.1.0-rc.22 and Start-Arbix.ps1 -Verify passed with native SQLite, 1459 manifest files and live false. Manifest SHA256 08C28EB9F884083C802C4AFC5A16D045A30A76CA099F17CBD4BBA3E3CEDA62B4. Isolated tmp/rc22-verification/probe.mjs used Fastify injection with sockets and fetch blocked. All three PowerShell selections opened distinct STOPPED cohorts with 100 USDT each side, 5/5/10 loss limits, 200 exposure budget, zero entries or reservations, 10 positions maximum, 5s cooldown and zero network attempts. Reopening 0.75 retained the UUID. Its isolated backup verified. Real-market fills, comparative returns and current contract terms were not verified.

## 2027-01-02 · Shadow-only shortlist

Removed early structural screening from paper selection. Compared existing breakout versions on chart-selected historical examples. See [offline evidence](TESTING_AND_ACCEPTANCE.md#offline-chart-comparison).

## Structural room first

Added a structural shortlist and guarded invalidated confirmations against quote-only revival. Focused tests and paired forward replay recorded in [acceptance](TESTING_AND_ACCEPTANCE.md#structural-room-first). No release.

## Profit room screen

Development added cost-aware activity ranking, structural room checks and directional shortlist evidence. [Focused comparison](TESTING_AND_ACCEPTANCE.md#profit-room-screen) recorded no fills. Standalone unchanged.

**2027-01-02** · Adjusted Development shadow freshness, target selection and confirmation handling. [Focused replay](TESTING_AND_ACCEPTANCE.md#shadow-v2-replay) recorded zero fills. Standalone rc.21 unchanged.

This log records implementation and evidence for the Binance Spot and USDⓈ-M Futures product. Earlier checkpoints and original verdicts are in the historical log. [Current handoff](CURRENT_HANDOFF.md) · [Roadmap](DEVELOPMENT_ROADMAP.md#binance-product-roadmap) · [Historical development log](archive/DEVELOPMENT_LOG.md)

Append entries in chronological order. Retain previous entries and append a correction when a later review changes the evidence. Record dates with the tested commit or worktree scope, registry IDs, changed paths, decisions, safety effects, actual commands and results, limitations, and remaining work.

This initial history was reconstructed from first-parent Git history and source and test inspection on 2026-12-17. Dates in the historical entries are Git commit dates. Changed paths are grouped where several commits form one milestone. Historical test filenames establish coverage additions. A run is recorded only where the handoff reports a result. To inspect the full path set, run `git show --name-status <commit>`.

## 2026-12-22 | Consolidated Task 1 Futures paper and portfolio risk

- Added a separately authorized isolated Futures paper runtime with adaptive leverage, partial IOC entries, protective exits, funding and liquidation simulation and durable recovery. Spot and Futures share aggregate admission limits and observed drawdown while retaining separate ledgers.
- Home now shows recorded equity samples, settled UTC activity and conditional intent decisions. Futures, Positions, Markets and Risk use the existing terminal data channel. No preview build or public market session ran.
- On base `10ae833`, 45 distinct focused engine cases, 10 dashboard tests and the three affected typechecks passed. Supervised market acceptance and broker-side protection remain pending. Task 2 starts with confirmation-time replay. [Verification](TESTING_AND_ACCEPTANCE.md#consolidated-task-1-binance-futures-paper-and-portfolio-risk)

## 2026-12-23 | Consolidated Task 2 Strategy intelligence, news and replay

- Added bounded research at `apps/market-engine/src/research/` with six versioned families, causal product-qualified evidence, prioritized catalogue screening, reviewed local or opt-in publisher receipts, and cancellable held-out and chronological walk-forward replay. Shared types and research UI extend Home, Markets, Strategies, News, Backtesting and Performance on the one central application.
- Wired reviewed research entry and continuation to the existing Spot and Futures runtimes. The Spot ledger records consumed setup times in schema version 3 to prevent repeat entries after restart. Both products retain Start, explicit automation, portfolio admission, durable SL/TP, separate accounting, the USD 50 ceiling and recovery. Replay and fixture outputs cannot activate a strategy.
- On base `f88fb6f`, 44 distinct engine cases and 21 dashboard cases passed serially, and shared types, engine and dashboard typechecks passed. No build, application session, exchange request or orders ran. Public-market model accuracy, publisher receipt availability and strategy profitability remain unverified. Task 3 follows under separate authorization. [Verification commands](TESTING_AND_ACCEPTANCE.md#consolidated-task-2-strategy-intelligence-news-and-replay) · [Research workspace](RESEARCH_WORKSPACE.md)

## 2026-12-23 | Consolidated Task 3 Trading sessions and execution

- Added the on-demand paper session, Fastify controls, dashboard status and optional duration and durable-entry limits. Bounded screening runs only after explicit preflight. Product runtimes keep their separate ledger and protection accounting. Stop and recovery preserve the USD 50 hard ceiling and default-off operator model.
- Added fixture-only Binance Spot OCO and Futures reduce-only algo request and reconciliation contracts and a separate durable intent journal. Unknown results and partially accepted protection retain exposure. The canonical launcher rejects live opt-in.
- On base `30d0c88`, 52 distinct engine and 12 dashboard cases and all three sequential typechecks passed. No build, public or private exchange request, application launch or real order ran. Sustained paper market acceptance, catalogue refresh, authenticated transport and live protection repair remain open. Task 4 follows under separate approval. [Verification commands](TESTING_AND_ACCEPTANCE.md#consolidated-task-3-trading-sessions-and-execution) · [Session runbook](TRADING_SESSION_RUNBOOK.md)

## 2026-12-23 | Consolidated Task 4 Release candidate

- Added a distinct demo equity/activity projection, compact Home summary, risk links and explicit conditional entry and protection levels. Chromium verified the final independent Windows package in dark and light modes and visited all routes. Read-only Start returned 409.
- Added atomic operator reload of a reviewed catalogue, mock-verified Binance signing and scoped account reconciliation, and explicit protection repair. Removed the unreferenced automatic Development API watcher and its dedicated test. The release contains the Binance terminal entry points. Source retained financial evidence and rollback references at base `c0b6c18`.
- Staged and verified the immutable sibling release `0.1.0-rc.1` on base `c0b6c18`. Fifty distinct engine cases, 22 dashboard cases and all three typechecks passed. Supervised paper, private event and protection acceptance, and populated-state restore and rollback remain pending. [Verification](TESTING_AND_ACCEPTANCE.md#consolidated-task-4-release-candidate)

## 2026-12-23 | Isolated ETH/USDT shadow research

- On Development base `91ad170`, added a standalone bounded public receipt and shadow CLI, rule validation and a shared replay projection for the six existing v1 strategies. Forward fills and unresolved holdings are reproducible from saved receipts. The app and both paper ledgers stayed closed. Strategy approval and runtime admission remain unchanged.
- Acquired 480 closed Binance Spot candles and five chronological fresh-depth receipts. Historical coverage had no depth and zero fills. The ETH/USDT SMC rule produced one modeled entry, which remained open in the shadow evidence. There were zero closed shadow trades and no strategy was eligible for promotion.
- Nine focused serial cases and the market-engine typecheck passed. Stage 2 still requires reviewed positive held-out and paper evidence and a fresh execution-eligible Spot catalogue. [Evidence and commands](TESTING_AND_ACCEPTANCE.md#ethusdt-isolated-shadow-research-on-2026-12-23-local-time) · [Research runbook](RESEARCH_WORKSPACE.md#isolated-ethusdt-shadow-research)

## 2026-12-23 | Depth-backed strategy evidence and Development cleanup

- Replayed six v1 rules on 180 historical bars each for Binance ETH/USDT and BTC/USDT using the archive recorder's chronological top-five depth. The only profitable held-out scope was BTC breakout with one close. Extended the original ETH SMC shadow tape and preserved its single entry through a later modeled exit at +0.012034607657 USDT net. Stage 2 remains blocked.
- Consolidated Development around the Binance runtime and routes. Kept Binance VWAP, shared quantity rules and the original safety ceiling validation in active modules. Preserved historical migration SQL, writer recovery and financial data. [Migration checkpoint](archive/README.md#source-checkpoint)
- Passed 126 focused serial engine tests and engine and dashboard typechecks. The changed dependency lockfile invalidated the old dashboard receipt by design. No build, trading service or order ran. [Results and inventory](TESTING_AND_ACCEPTANCE.md#depth-backed-strategy-research-and-development-cleanup)

## 2026-12-23 | Multi-instrument strategy validation and Strategies preview

- On base `aa4fef2`, evaluated all six v1 strategies over two disjoint depth-backed dates per Binance Spot BTC, ETH, SOL and XRP. Recorded 22 held-out closes. One positive breakout close each for BTC, SOL and XRP remained below the ranking and approval minimums. SMC lost in each instrument's aggregate held-out results. Four new shadow tapes added 16 complete frames and no fills. The previous ETH SMC close stayed in scope as historical shadow evidence.
- Added a reproducible validation index that counts planned and completed evidence, rejects overlapping reports, separates closed net from unresolved shadow costs, and displays operator approval independently. The dashboard loads it read-only and never arms execution.
- Two engine cases, one dashboard case and both typechecks passed. Prepared and verified `build-cm0j2e` in one compilation. Guarded Stage 2 remains blocked and the Development ledgers and Production candidate remained closed. [Evidence](TESTING_AND_ACCEPTANCE.md#multi-instrument-strategy-validation)

## 2026-12-23 | Operator-controlled forward shadow sessions

- Added Start and Stop to Strategies and Backtesting in a dedicated Development profile. The default research scope is BTC, SOL and XRP with breakout displayed first and all six rules evaluated. The bounded sampler reuses Binance chart, depth and request budgets and preserves genuine recorded evidence atomically by instrument.
- Journal replay resumes open simulations across process restarts, excludes duplicate observations and clears pending entries at a new capture boundary. The independent held-out engine and trading admission continue to consume their existing evidence only.
- Nine engine and two dashboard focused serial cases plus both typechecks passed. Compiled and verified `build-1n0vCI` once after the operator closed the prior launcher. A supervised public run through the new controls remains pending. [Verification](TESTING_AND_ACCEPTANCE.md#dashboard-forward-shadow-session-verification)

## 2026-12-23 | Shadow monitoring and validation progress

- Restored the supervised BTC breakout simulation from the unchanged operator tape. Added separate shadow position panels, recorded candles with overlays, sampled valuation and continuation decisions. Archived and live-tape research counts assemble by scope, while reviewed paper progress and approval remain distinct.
- Extended operator windows to 30 minutes with expiring metadata refresh and per-observation execution bounds. Preserved manual Start and Stop, bounded resource limits and conservative gaps. The existing fresh-entry and guarded execution requirements remained in force.
- Ten engine tests, three dashboard tests and both typechecks passed. Verified the actual saved position using a listener-free API injection and compiled one verified dashboard bundle, `build-mSwpgB`. No new market session or trade ran. [Evidence](TESTING_AND_ACCEPTANCE.md#shadow-position-monitoring-and-validation-progress)

## 2026-12-23 | Individual shadow evidence review and independent holdout extension

- Reconciled 93 of 93 operator captures, seven closed simulations and three open positions without altering original tapes. Added immutable per-close review receipts and overlap-aware validation progress. No simulated close met the requirements for reviewed paper credit.
- Preserved all earlier evidence and evaluated four predeclared October windows across all six v1 strategies. No new breakout holdout closed. The fresh unsigned Binance catalogue qualified BTC and ETH under the public fee estimate for the receipt lifetime. SOL and XRP stayed research-only.
- Added reviewed-paper counts and net to the dashboard's instrument-filtered validation table, separate from simulation and operator approval. Eight focused engine tests, three dashboard tests and both package typechecks passed. No dashboard build, launcher restart or guarded order took place. Stage 2 remains blocked. [Acceptance evidence](TESTING_AND_ACCEPTANCE.md#operator-shadow-evidence-review-and-independent-holdout-extension)

## 2026-12-23 | Isolated guarded BTC Spot paper research

- Added the Development-only 20 USDT research ledger, scoped manual session, cancellable Binance catalogue preflight, paper fill receipts and detached evidence export. The current terminal labels research positions and net results. Approved admission and shadow evidence remain separate.
- Preserved all prior studies and added the predeclared September BTC window for all six strategy rules. Breakout added zero closes. SMC added one close at −0.045109931763 USDT. Prior evidence and research ledgers were left intact.
- Focused engine coverage verified admission, limits, partial fills, fees, residual accounting, reconciliation and ledger separation. Two focused dashboard control tests passed. Supervised BTC execution evidence and approved ETH Stage 2 remain pending. [Acceptance evidence](TESTING_AND_ACCEPTANCE.md#isolated-guarded-btc-spot-paper-research)

## 2026-12-23 | Guarded research Stage 1 shutdown and freshness

- Reconciled the original isolated ledger after the three-minute operator session. Verified SAFE_TO_EXIT, exit code 0, port and writer release, 20 USDT, zero fills or fees and no positions or outstanding reserves.
- Traced the diagnostic BUY label on Home and changed source presentation to suppress missing, stopped and expired levels. Three focused serial tests and both package typechecks passed. No build or session was opened. Fill evidence and approval remain pending. [Acceptance evidence](TESTING_AND_ACCEPTANCE.md#guarded-research-stage-1-reconciliation)

## 2026-12-23 | Canonical dashboard expiry browser verification

- Compiled and verified `build-U7VsVt` once. Chromium confirmed expired BUY and SELL rows lost their direction and levels, stale research rendered **Abstain**, and all eleven routes rendered with intercepted read-only fixtures. Development stayed closed and the original ledger digest matched. [Acceptance evidence](TESTING_AND_ACCEPTANCE.md#canonical-dashboard-expiry-browser-verification)

## 2026-12-23 | Extended Spot shadow research preflight

- Reused `build-U7VsVt` and the original BTC, SOL and XRP tapes. Verified the idle read-only responses display all three retained positions, six strategy families and the independent validation index. No new capture, fill or build ran. [Preflight evidence](TESTING_AND_ACCEPTANCE.md#extended-spot-shadow-research-preflight)

## 2026-12-23 | Shadow research reconciliation

- Reconciled 42 saved observations in the final 15-minute run, 11 total simulated closes and three open positions across the original tapes. Independent fill and mark arithmetic matched the corrected projection. Identified the prior 93 observations as a separate run.
- Corrected cumulative fees shown as position fees and fractional rounding drift in previously closed net. Labeled current, archived and DEMO scopes in the dashboard. Eight focused tests and both typechecks passed. No rebuild, feed or new session ran. [Acceptance evidence](TESTING_AND_ACCEPTANCE.md#shadow-research-reconciliation-audit)

## 2026-12-23 | Read-only shadow preview browser verification

- Enabled optional saved-tape display in the canonical read-only preview while capture and paper control stay disabled. One serial regression and the engine typecheck passed.
- Prepared and verified `build-nHx3mi` once. Chromium confirmed identical saved positions and corrected accounting on Strategies, Home and Positions. The original file digests matched and the preview remains idle. [Acceptance evidence](TESTING_AND_ACCEPTANCE.md#read-only-shadow-preview-browser-verification)

## 2026-12-23 | Unified trading intelligence and independent breakout comparison

- Development base `111b703` plus the existing local changes. Added `unified-decision.ts`, `global-news-registry.ts` and `news-reaction.ts`. Wired the analysis through the existing market intelligence, research workspace, terminal API, shared contracts and dashboard. Global sources use a manual News refresh or an explicit screener opt-in. Protection reviews are advisory. No financial credentials or execution changes were introduced.
- The targeted search found no local Freqtrade or other trading-bot checkout under `D:/Dream`, the repository parent or the `inspection` folder. Reviewed Freqtrade's informative timeframe, strategy and look-ahead documentation and the project license. Reused the architectural concepts with the existing ArbiX rules and data types. No reference code was imported. [Freqtrade strategy documentation](https://www.freqtrade.io/en/stable/strategy-customization/) · [Look-ahead guidance](https://www.freqtrade.io/en/stable/lookahead-analysis/) · [Freqtrade license](https://github.com/freqtrade/freqtrade/blob/develop/LICENSE)
- From `apps/market-engine`, ran `node --import tsx src/research/shadow-paper-cli.ts archive-inputs ../../tmp/unified-intelligence-20261223 BTCUSDT 2026-08-01` and `compare-breakout` as documented in the research guide. Received a bounded public depth archive and ran the predeclared chronological comparison. Each breakout version lost 0.050176253534 USDT on one held-out close. The saved BTC shadow diagnostic had two closes and +0.406077034513 USDT for both. Neither version gained approval credit. The original three tape digests matched. [Replay commands](RESEARCH_WORKSPACE.md#compare-experimental-breakout-with-the-baseline)
- Ran `node ./node_modules/typescript/bin/tsc --noEmit` from each affected app. Both passed after correcting incomplete fixture types. Ran `node ./node_modules/vitest/vitest.mjs run src/research/research.test.ts src/market/binance-market-intelligence.test.ts --maxWorkers=1 --no-file-parallelism -t 'experimental breakout|monotone|Global Crypto|publisher RSS|reviewer scope|held-out expectancy|traverses every|guarded decision|coalesces|uses two independent|bounded public USDT|causal fill|read-only research API'` in the engine, with 13 passing. Follow-up filters checked only affected market and news paths, including the new manual screen opt-in. Ran `node ./node_modules/vitest/vitest.mjs run src/pages/StrategyResearch.test.tsx --maxWorkers=1 --no-file-parallelism -t 'blank Spot|source authenticity'` in the dashboard, with two passing. In total, 14 distinct engine cases and two dashboard cases passed. No full suite or build ran.
- The public publisher check accepted the Federal Reserve, AWS and NVIDIA. SEC remained unavailable and no current scoped reaction was observed. Keep Stage 2 blocked and seek genuinely independent forward evidence. Refresh the dashboard bundle separately for the next browser review. [Acceptance evidence](TESTING_AND_ACCEPTANCE.md#unified-trading-intelligence-and-breakout-comparison)

## 2026-12-23 | Unified dashboard and operator paper policy

- Development base `e25b308`. Updated the existing terminal hook and shared shell query, centralized Home summary, added product workspaces and Settings, and exposed scoped journals and risk settings through the existing API. Policy settings and loss locks use the existing SQLite writer. The scoped cleanup found no retired routes or dependencies to remove. Retained safety checks that reject obsolete launcher configuration and preserved historical ledgers and tapes.
- From both affected apps, ran `node ./node_modules/typescript/bin/tsc --noEmit`. The engine used serial Vitest filters in `paper-operator-settings.test.ts`, `paper-session.test.ts`, `spot-paper-runtime.test.ts` and `futures-paper-runtime.test.ts` for operator policy, monthly guard, UTC closes, product receipts, explicit starts and protected recovery. The dashboard used serial filters in `TradingTerminal.test.tsx` and `StrategyResearch.test.tsx` for shared navigation, daily and combined projections, settings, mark freshness, virtualization and level expiry. Both typechecks and nine focused cases per app passed. No full suite, soak or parallel worker run.
- The canonical prepare and `--verify` commands produced `build-Gh3fTZ`. Ran `node tmp/operator-workspaces-browser.mjs` against the canonical port. All 11 routes and four screenshots verified in one read-only Chromium session. Settings writes were verified against temporary SQLite storage by the offline tests. The read-only preview has no financial writer. [Acceptance evidence](TESTING_AND_ACCEPTANCE.md#unified-dashboard-and-operator-paper-policy)

## 2026-12-23 | Binance read-only account connectivity

- Development base `3a18315`. Added opt-in local credential input, a fixed GET-only account client, the separate account routes and dashboard panels, and server-side planning allocation validation in the existing policy store. The reader checks Binance API-key permissions before any private account data request. Refreshes remain manual. Operator account data and planning amounts stay outside the guarded paper and native execution inputs. [Account workflow](BINANCE_READ_ONLY_ACCOUNT.md)
- Both apps passed `node ./node_modules/typescript/bin/tsc --noEmit`. Engine command `node ./node_modules/vitest/vitest.mjs run src/sessions/binance-read-only-account.test.ts src/sessions/binance-private-rest.test.ts src/portfolio/paper-operator-settings.test.ts --maxWorkers=1 --no-file-parallelism` passed ten cases. The separate filter `-t 'structured Spot commissions|server-owned Binance snapshots'` across the account and Spot runtime files passed two added cases. Dashboard command `node ./node_modules/vitest/vitest.mjs run src/pages/TradingTerminal.test.tsx --maxWorkers=1 --no-file-parallelism -t 'shared sidebar|revisioned paper policy|manual Binance balance|separately labeled market mark|downgrades a retained'` passed five cases.
- The PowerShell launcher parsed successfully. Tape and guarded-ledger hashes matched. The preview and prior bundle were left running. No private API request, credentials, session Start, order, build or full test suite ran. [Acceptance](TESTING_AND_ACCEPTANCE.md#binance-read-only-account-connectivity)

## 2026-12-23 | Binance-only documentation migration

- On base `6223287`, reconciled the active product, operating guides, safety rules and verification evidence. Moved historical material to a labelled archive and kept exact retired guide paths available through the source checkpoint. [Historical index](archive/README.md)
- The active Markdown search went from 1,165 migration-related matches in the original tree to 12 references to the existing dashboard-bundle tool and receipt path. Verified local document links and anchors. Trading code and financial records were outside the change. [Occurrence audit](archive/MIGRATION_AUDIT.md)

## 2026-12-23 | Spot diagnostics and Futures contract reads

- On Development base `d2b80c6`, inspected only cached local account status. Confirmed fresh USDⓈ-M wallet evidence and the prior generic Spot product error. The historical Spot upstream cause could not be determined. Fixed the confirmed non-ASCII Spot asset normalization gap and added bounded, sanitized diagnostics and exchange backoff.
- The Futures account panel now prefills `BTCUSDT` for scoped commission and leverage bracket reads. Fourteen focused engine tests, two filtered dashboard tests and both app typechecks passed. The running app was left in place. No authenticated refresh or dashboard build ran, so Spot recovery and real Futures contract data remain pending. [Checks and commands](TESTING_AND_ACCEPTANCE.md#spot-diagnostics-and-futures-contract-reads)

## 2026-12-23 | Account precision and commission audit

- On Development base `9a9f00d`, verified cached Spot default fee shape and BTCUSDT Futures commission and brackets. Both snapshots had expired. Signed account requests and account values were outside the audit logs.
- Updated the account views to render exact decimal strings, make nonzero holdings visible with optional zero rows, and open reported fee and bracket details by default. Added the normalized Futures asset view from the existing account response.
- Twelve account cases, two allocation cases and two dashboard cases passed serially. Shared types and both apps passed `tsc --noEmit`. The first shared-types command resolved the wrong compiler path and was rerun with the existing engine compiler. No build, restart, authenticated request or write to the running app ran. [Checks and commands](TESTING_AND_ACCEPTANCE.md#account-precision-and-commission-audit)

## 2026-12-23 | Account dashboard browser verification

- On Development base `547b74e`, suppressed expired fee and bracket tables before preparation. The operator closed the previous account viewer. Compiled the canonical bundle once and verified `build-nKEkXd`, including the served HTML, JavaScript and CSS hashes.
- Chromium verified all 11 routes and account rendering with synthetic fixtures. The actual preview denied Start and Settings writes with HTTP 409. The preview stays STOPPED on port 5173. Earlier allocation regressions establish the amount-specific checks and were not repeated. No credentials, financial ledger or exchange requests were used. [Browser acceptance](TESTING_AND_ACCEPTANCE.md#account-dashboard-browser-verification)

## 2026-12-23 | Supervised Binance fee and BTCUSDT Futures bracket reads

- On Development base `547b74e` with existing local changes, reused `build-nKEkXd` in an account-only launcher. Four serial permission-checked refreshes returned fresh Spot account defaults, BTCUSDT and ETHUSDT Spot rates and BTCUSDT USDⓈ-M rates and leverage tiers. The local receipt records only requested account fee and bracket fields with UTC observation, completion and expiry.
- Reviewed the unchanged Settings guard and prior allocation regressions. The account viewer had no policy writer or paper ledger. No settings write, order, transfer, withdrawal, automation, rebuild, source change or test rerun occurred. [Account evidence](TESTING_AND_ACCEPTANCE.md#fresh-binance-commission-and-btcusdt-futures-bracket-verification)

## 2026-12-23 | Repository-wide Binance-only cleanup

- On Development base `547b74e`, archived the original inspection exports and retired migrations. Shared SQLite now requires an explicit product schema and ledger path. Removed the observer proxy and changed the canonical dashboard preparation tool and cache names without moving the existing viewer's bundle.
- Fifty-four focused serial cases and both affected app typechecks passed. Verified 22 direct package resolutions and both launchers. The Production source trace included 76 runtime modules. No build, release staging, account request or market session ran. [Audit and evidence](archive/REPOSITORY_MIGRATION.md)

## 2026-12-23 | Binance Futures fee fallback

- On Development base `547b74e`, added a shared fee resolver for same-contract account rates, sourced operator estimates and an explicit versioned Binance standard estimate. Catalogue, modeled opportunities, replay and paper accounting use the selected taker basis. Existing positions retain their recorded fees. New positions pin their fee evidence for durable exits and recovery.
- Fourteen focused engine cases, three dashboard cases and the final one-case admission regression passed serially. Engine, dashboard and shared types passed typechecking. The latest commission refusal remains unresolved. No authenticated refresh, application launch, build or trading occurred. [Checks and results](TESTING_AND_ACCEPTANCE.md#futures-fee-fallback)

## 2026-12-24 | First supervised Futures observation

- On Development base `6e9ebc2`, added a single-contract observation scope with automation off and no entry plans. Three scoped engine cases and the engine typecheck passed. Verified `build-5FPrTD` after one preparation. The sampled BTCUSDT minimum legal notional exceeded the 50 USDT cap in both directions.
- The operator manually started BTCUSDT observation. Public market data and analytics were visible. The runtime latched on an unavailable public Futures input before the three-minute timer. Exit code 1 retained the latch while releasing the listener and SQLite writer. Read-only reconciliation confirmed an intact 20 USDT wallet with zero activity or exposure. [Acceptance evidence](TESTING_AND_ACCEPTANCE.md#first-supervised-btcusdt-futures-observation-outcome)

## 2026-12-24 | Futures recovery and capital eligibility

- Added bounded observation resampling, sanitized market input diagnostics and a fixed 1× public capital screen with Settings gates. Eleven engine and three dashboard fixture cases and all affected typechecks passed. Prepared and verified one dashboard bundle.
- Four public market batches and three shortlist candle reads produced an XAUTUSDT observation candidate. A current account bracket still requires the operator's masked read-only workflow. No paper session started. The first ledger checksum and latch remain unchanged. [Verification](TESTING_AND_ACCEPTANCE.md#futures-recovery-and-capital-screen)

## 2026-12-24 | Supervised XAUTUSDT Futures observation

- Verified the operator-refreshed XAUTUSDT commission and applicable bracket locally. The latest public screen passed at 1× under the 20 USDT simulated budget and the 50 USDT exposure cap. Reused the canonical bundle. A focused regression passed for the legal minimum quantity in Futures depth analysis.
- The operator started one observation. Both directions abstained across the six strategies and ten evaluated snapshots. The RAM guard stopped the session after 145.933 seconds. The launcher closed with code 0 and the isolated ledger reconciled to 20 USDT with zero activity. Natural timed Stop remains pending. [Acceptance evidence](TESTING_AND_ACCEPTANCE.md#xautusdt-supervised-observation-outcome)

## 2026-12-24 | Integrated guarded Spot and Futures research

- Added the isolated opt-in profile, shared three-minute and one-entry admission with host resource guards, NORMAL 1× Futures, bounded strategy screening and research fill evidence. Reused prepared Spot rules, the candle cache and sampled Futures marks. Home exposes an on-demand health sample.
- Focused serial fixtures and sequential affected typechecks passed on the local Development tree. No public or private data was requested. Launch waits for reviewed Futures inputs, stable resource headroom and verification of a new dashboard bundle. [Acceptance evidence](TESTING_AND_ACCEPTANCE.md#integrated-guarded-research-and-resource-gates)

## 2026-12-25 | Binance connectivity egress-IP diagnostic

- On Development HEAD `0566a55` with uncommitted test and documentation updates, added structured numeric HTTP status and Binance error-code metadata to account read failures and a bounded public egress-IP diagnostic in the existing account reader. The diagnostic runs once on explicit operator request or Binance `-2015`, uses a separate unauthenticated fetch with a 2.5-second timeout, 1 KiB response cap and no redirects, applies a 15-second local cooldown, returns only a validated IP or fixed failure text, and displays an allowlist/credential/permission warning in the dashboard. It never changes Binance permissions or IP restrictions, retries signed requests, polls continuously or starts a background service.
- Preserved permission-first signed GETs, the shared 15-second refresh cooldown, 60-second snapshots, request bounds, rate-limit backoff and combined USD 50 safeguards. Added focused tests proving independent guarded Spot research continues on its Spot-only ledger and public data without private Futures account evidence, while combined integrated guards remain unchanged.
- Shared types, engine and dashboard typechecks passed. Focused serial engine command passed 76 cases across 6 files; `TradingTerminal.test.tsx` passed 20 dashboard cases. No authenticated Binance request, build, launch, ledger write or real public-IP lookup ran. [Checks and commands](TESTING_AND_ACCEPTANCE.md#binance-connectivity-egress-ip-diagnostic)

## 2026-12-25 | Continuous approved paper runtime

- Added a manual-start, Development-only profile with an in-memory public catalogue refresh, bounded selection and analysis, timed or manual sessions, and configurable entry quotas. The approved executors and the USD 50 combined cap remain authoritative. Flat healthy Futures can be parked without reassigning its allocation.
- Eight distinct focused engine cases, three dashboard cases and the affected typechecks passed. The supervised operation and profitability gates remain open. [Acceptance](TESTING_AND_ACCEPTANCE.md#continuous-approved-paper-runtime)

## 2026-12-25 | Trading intelligence and continuous guarded research

- Wired causal price action and multi-timeframe context into the continuous scanner, bounded publisher acquisition and paper risk. Added isolated guarded research, flat Spot rotation, NORMAL 1× Futures, monotonic durable stop updates and settled session reporting in the existing terminal.
- Ran focused serial fixtures and affected typechecks. Supervised publisher coverage, real-market fills, independent approval credit and Production remain open. [Verification](TESTING_AND_ACCEPTANCE.md#continuous-guarded-research-and-trading-intelligence)

## 2026-12-25 | Continuous market-data recovery

- Reviewed the first continuous guarded failure on `cfd7cc8`. ETHUSDT freshness was lost before the timer. The exact upstream failure remains unknown. The old global recovery path and original ledger evidence were preserved for review.
- Updated the Binance Spot adapter, Spot and Futures runtimes, session controller, catalogue and publisher reads. Offline fixtures verified sequence bridging, bounded recovery and flat failover, immediate entry blocking, catalogue expiry, durable exposure and sanitized publisher reporting. The market-engine typecheck and 27 distinct focused engine cases passed.
- Reused verified dashboard `build-orjmZN` and staged a fresh 20 USDT per product research cohort. The 30-minute, two-entry profile is parked in STOPPED with Futures off for entry. The next manual Start is pending. [Handoff](CURRENT_HANDOFF.md#continuous-market-data-recovery-and-supervised-session-staged) · [Evidence](TESTING_AND_ACCEPTANCE.md#continuous-market-data-recovery)

## 2026-12-30 | Adaptive Spot admission and lightweight Windows release

- On Development `cfd7cc8` with the existing recovery changes, reproduced the fixed-size stressed-loss rejection and verified a smaller legal ETH paper entry, exit and restart on an isolated ledger. Added sourced wider experimental Spot estimates, bounded deduplicated admission evidence, flat preflight retry and equivalent guards.
- Removed repeated idle UI reads, redundant fresh catalogue ticker collection and repeated top-level book sorting. Bounded retained depths and reported engine heap, external memory and cache counts. Reused one new verified dashboard bundle across the standalone and Development profiles.
- Engine and dashboard typechecks and focused serial regressions passed. The precompiled standalone paper smoke was stopped and flat. Development reopened with both old preflight latches intact. The updated public-market run and active memory measurements await explicit operator reconciliation and Start. [Acceptance](TESTING_AND_ACCEPTANCE.md#december-30-execution-blockers-and-lightweight-standalone)

## 2026-12-30 | Standalone continuous guarded research rc.5

- Added an explicit release launch and backup mode for research state. The precompiled runtime uses the existing continuous scanner, admission, news and guarded execution paths. A separate state directory contains both ledgers and research receipts. Clean state starts with 20 simulated USDT per product and 60-minute and five-entry limits. Futures remains parked pending reviewed terms.
- Six focused serial cases, the engine typecheck, launcher syntax and 1,436 manifest entries passed. Reused the dashboard bundle and verified the stopped profile and 60-minute and five-entry controls in Chromium. Verified graceful exit and the scoped SQLite backup. No market session was started. [Acceptance](TESTING_AND_ACCEPTANCE.md#standalone-continuous-guarded-research-rc5)

## 2026-12-30 | Standalone persistent protection rc.6

- Confirmed from the existing API that rc.5 exhausted recovery after PUMP/USDT WebSocket code 1006 with one retained position. The old session deadline stopped its background reconnect. Both latches were preserved.
- Kept the existing open-position executors active through temporary public-data outages and normal drain. Added bounded retries, a Spot reduce-only REST fallback, durable revision deduplication and connectivity diagnostics. Preserved manual recovery and native protection requirements for any future live rollout.
- Both affected typechecks, 86 serial engine tests, three dashboard tests and the standalone manifest check passed. rc.6 was staged separately. Supervised market recovery remains pending. [Acceptance](TESTING_AND_ACCEPTANCE.md#persistent-open-position-protection-rc6)

## 2026-12-30 | PUMPUSDT recovery settlement and control wording

- Reconciled the rc.6 Spot exit to fresh REST depth and the `operator recovery` reason. Established that the flat-only reset uses a separate server action and cannot initiate a fill.
- Clarified drain, emergency stop, recovery and reset in the dashboard source. Dashboard typecheck, two filtered dashboard cases and the existing focused engine recovery case passed. Preserved the running release and financial records. [Acceptance](TESTING_AND_ACCEPTANCE.md#rc6-pumpusdt-reconciliation-settlement)

## 2026-12-30 | Standalone monitoring recovery rc.7

- Added protection-only monitoring after reopen, separate operator consent for drain, and daily exit-cause statistics from durable receipts. Preserved the original protection, pending exits, latches and P&L.
- Both typechecks, 80 affected engine cases, four dashboard cases and the packaged manifest check passed. Staged rc.7 without starting a session. [Acceptance](TESTING_AND_ACCEPTANCE.md#rc7-non-liquidating-connectivity-recovery)

## 2026-12-30 | Trend Following exit audit and decision history

- Reconciled both rc.7 settlements using original ledger rows and WebSocket depth receipts. Recorded strategy invalidation for PUMPUSDT and hard stop-loss for STRKUSDT.
- Added a bounded decision history and conservative readiness projection during market recovery. The running supervised session and financial records remained untouched. [Audit and verification](TESTING_AND_ACCEPTANCE.md#rc7-trend-following-exit-audit-and-trading-decision-timeline)

## 2026-12-30 | Completed session review and rc.8 package

- Reconciled the ETH timer-aligned session drain and the two earlier Trend Following losses. Verified all three catalogue hashes and identified the lot residue that outweighed ETH's gross price gain.
- Built one dashboard bundle and verified rc.8. The packaged Timeline rendered and used isolated SQLite copies to verify historical reads and persistence. Monitoring and drain guards passed offline. [Review and package evidence](TESTING_AND_ACCEPTANCE.md#rc8-packaged-timeline-and-recovery-verification)

## 2026-12-30 | Post-entry paper management and Production admission boundaries

- Added opt-in position management to the continuous guarded session, guarded full-depth expiry, distinct timeline events and dashboard phases. Added shared configurable position and pacing limits to audited paper Settings. Preserved prior replay, ledger records and loss policies.
- Extended the existing Binance-only fixture execution contract with durable pre-submit capital reservation, verified order IDs, scoped Futures hedge protection and startup recovery. Recorded the continuous Production control requirements and the remaining protected-drain, account-integration and Testnet gates. Live remains locked.
- Focused serial engine and dashboard verification on base `f8eb9cc` is recorded with the worktree changes. No bundle, release or market session ran. [Acceptance](TESTING_AND_ACCEPTANCE.md#post-entry-management-capital-pacing-and-native-protection)

## 2026-12-30 | Standalone rc.9 and isolated exchange acceptance preparation

- Staged rc.9 once from the verified Development bundle. Verified manifest, native SQLite, populated-copy STOPPED launch, existing Timeline rows and graceful close. Preserved actual standalone ledgers, configuration and rollback assets.
- Extended the offline exchange contract for protected multi-position ownership, durable pacing and atomic reservation. Added scoped account inventory, bounded fill and funding readers, and a masked Testnet GET-only probe. Kept order-capable code outside the packaged runtime.
- The engine typecheck and 19 focused fixture cases passed. Testnet order testing and Production exchange integration remain pending. [Verification](TESTING_AND_ACCEPTANCE.md#rc9-standalone-and-native-protection-preflight)

## 2026-12-30 | Spot Testnet inventory diagnostics

- Traced the generic signed probe failure to discarded transport and parsing diagnostics. Added the endpoint, failure stage, safe category, HTTP status and numeric Binance code to the Development launcher. Spot Testnet GET scope and signing parameters remain unchanged.
- Market Engine typecheck, 16 focused transport cases and a mocked masked PowerShell-to-Node launch passed. The operator's authenticated response is still needed to determine the exchange-side failure. No build or release was prepared. [Verification](TESTING_AND_ACCEPTANCE.md#spot-testnet-signed-inventory-diagnostics)

## 2026-12-30 | Spot Testnet parsing and operator time

- Reproduced the Spot Testnet inventory failure with Binance's documented Unicode faucet asset. The shared Spot identity reader preserves valid UTF-8 names and exact amounts. The launcher displays schema-level failure metadata without private values.
- Added browser-local date and time preferences, shared timestamp formatting and local-calendar performance on the existing terminal read. Financial risk retains UTC. Focused serial tests and both typechecks passed on the Development worktree. Authenticated retry and a prepared dashboard bundle remain pending. [Verification](TESTING_AND_ACCEPTANCE.md#spot-testnet-inventory-parsing-and-operator-time)
- The operator's authenticated Spot Testnet inventory retry passed with 550 asset rows and zero open orders or positions. Verified `build-R9kHuC` in Chromium, including all 11 routes and persisted date and time preferences. The read-only launcher closed cleanly and released port 5173. [Acceptance](TESTING_AND_ACCEPTANCE.md#spot-testnet-inventory-parsing-and-operator-time)

## 2026-12-30 | Spot Testnet native protection preflight

- Added a Spot-only GET preflight to the existing masked probe for scoped virtual balances and ETHUSDT commission. Public Testnet rules and the operator's virtual balances supported an indicative one-entry scenario. The current fixture-only execution and Spot baseline ownership gaps still block exchange acceptance. [Preflight evidence](TESTING_AND_ACCEPTANCE.md#spot-testnet-native-protection-preflight)
- Added an isolated Spot Testnet transport and a dedicated journal for one ETHUSDT entry and its native OCO. Verified fixture behavior for partial fills, protected shutdown, durable ownership, unknown outcomes and restart. The operator passed the authenticated GET-only plan after launcher-path and account identity corrections. Exchange order acceptance remains pending. [Transport evidence](TESTING_AND_ACCEPTANCE.md#isolated-spot-testnet-execution-transport)

## 2026-12-30 | Spot Production source and product-specific decisions

- Staged the Spot account and candidate cycle in `sessions/spot-production-*` under an immutable live lock. Reused scoped signing and the native journal, fill and OCO validators. Added owned cash and fill reconciliation, combined reservation and concentration checks, and bounded local exit observation for the Decision Timeline. Production credentials and the isolated account journal have no operator launch path in this build.
- Extended the existing Futures market mark cache, shared market intelligence and Markets display with optional index basis. Preserved separate instruments, directional signals, funding and margin requirements, plus shared research computations and news.
- On base `bd8cf0b`, ten selected engine tests, one selected dashboard case and both typechecks passed. No builds, launches, production requests, credentials or exchange orders. Futures Demo is deferred. [Evidence](TESTING_AND_ACCEPTANCE.md#spot-production-source-preparation-and-product-isolation)

## 2026-12-31 | Decision Timeline and recorded validation snapshot

- Persisted UUIDs for unified paper, guarded research, shadow and configured replay starts. The Timeline links new admissions and receipts, preserves historical timestamps and projects exact entry and exit evidence. Existing Spot and Futures protection and accounting still own settlement. Added per-strategy net P&L, expectancy, settled drawdown and sample counts. The UI reuses the Dhaka/UTC formatter and existing on-demand fetch.
- Froze 13 declared historical windows from the existing depth-backed campaign and verified the file through the normal workspace loader. No new observations or simulated results were created. Current source passed 12 focused engine tests, one dashboard test and both package typechecks. Updated standalone packaging and future supervised acceptance remain open. [Evidence](TESTING_AND_ACCEPTANCE.md#decision-timeline-sessions-evidence-and-held-out-snapshot)

## 2026-12-31 | Standalone rc.10 Timeline packaging

- Prepared one canonical dashboard, `build-1ePJb1`, and published `0.1.0-rc.10` beside rc.9. The native SQLite and 1,439-file verification passed. An isolated packaged API and Chromium check verified historical fills, distinct session IDs after reopen, strategy settlements and Dhaka/UTC display. The current listener, ledgers and backup inventory were preserved. First use against operator state and supervised market validation remain pending. [Evidence](TESTING_AND_ACCEPTANCE.md#standalone-rc10-timeline-and-history)

## 2026-12-31 | Continuous guarded duration and concurrent positions

- Removed the standalone implicit 60-minute cap and retained saved operator caps and the default five-entry limit. Guarded screening now alternates held instruments and candidates. Spot rotates only idle subscriptions with held books retained. Futures keeps reduce-only reads prioritized while sampling eligible new contracts in its existing loop.
- On Development base `bd8cf0b`, the engine typecheck and 16 selected regression cases passed. Both simulated products proved two concurrently protected positions. Resource and freshness limits can reduce attainable concurrency. Packaging and supervised verification remain pending. [Evidence](TESTING_AND_ACCEPTANCE.md#continuous-guarded-paper-duration-and-concurrent-positions)

## 2026-12-31 | Standalone rc.11 guarded durations and positions

- Reused verified dashboard `build-1ePJb1` and published rc.11 alongside rc.10. The standalone manifest and native SQLite passed verification. Isolated Chromium confirmed duration selection and saved cap editing. The precompiled combined execution fixture held four positions, settled one by its stop, and reopened the three others under the existing recovery latches. Operator state and the existing release were left intact. [Evidence](TESTING_AND_ACCEPTANCE.md#standalone-rc11-duration-controls-and-concurrent-execution)

## 2026-12-31 | Advanced paper position management

- Added per-position partial take-profit and fee-aware stop management to the existing continuous guarded Spot and Futures runtimes. Structural exits and trailing reuse the closed-candle research context. Separate SQLite audit records accompany partial fills and stop changes in the same transaction. No new worker, feed, or timer was added.
- On Development base `25badca`, 17 selected serial cases and the engine typecheck passed. The native adapter rejects replacement without a verified protection handoff. Both accepted and ambiguous exchange fixtures kept their protective order IDs. rc.11 was outside the work. Operational market validation, a subsequent package and native replacement acceptance remain open. [Evidence](TESTING_AND_ACCEPTANCE.md#advanced-paper-position-management)

## 2026-12-31 | Momentum Surge and paper entry pause

- Added research-only 1m, 5m and 15m surge evaluation and confirmation-time replay using shared candle and depth caches. The existing version 1 manifest configures thresholds. The six-strategy guarded and historical workflows retain their prior scope.
- Added a session-scoped pause at the common admission gate with an explicit resume and a separately confirmed drain. On base `25badca`, 13 engine and four dashboard tests and all three affected typechecks passed. No build, market session or access to rc.11 occurred. [Evidence](TESTING_AND_ACCEPTANCE.md#momentum-surge-and-paper-entry-pause)

## 2026-12-31 | Consolidated standalone rc.12 and isolated capital migration

- Reconciled the stopped rc.11 session on copies. Preserved its four closes and −0.27308468 USDT session result. On Development base `dd6f591`, added paired contribution auditing, expanded paper policy, reviewed 1×/2×/3×/5× leverage, and durable profit-management projections. Released rc.12 with `build-oG8zSH`, verified populated rollback on rc.11 copies and backed up the separate successor state. The stopped package served eleven routes and exited cleanly without market requests or Start. Reviewed Futures and Production acceptance remain open. [Evidence](TESTING_AND_ACCEPTANCE.md#standalone-rc12-expanded-guarded-research)

## 2026-12-31 | Standalone rc.13 continuous recovery and strategy audit

- Confirmed rc.12's preflight timeout and one-shot recovery on the existing read-only session records. Continuous guarded research now waits and retries with bounded recovery and keeps open positions protected. The expanded session count defaults to unlimited and accepts ten entries. The concurrent cap and sizing, leverage and financial risk limits remain authoritative.
- Audited all seven strategies and verified the 13 original holdout hashes. No strategy promotion or threshold change. On base `0388ba6`, focused engine and dashboard checks and typechecks passed. Staged `build-jpyJWt` in rc.13 and verified the package and compiled recovery on fixtures and isolated ledger copies. No operator state writes or market Start. [Evidence](TESTING_AND_ACCEPTANCE.md#rc13-continuous-recovery-and-strategy-audit)

## 2026-12-31 | Running rc.13 scanner inspection and Home activity

- Read-only session evidence showed continuing Spot and Futures research and idle Spot rotation. At the inspection cutoff, no conditional entry had reached admission. The Timeline contained seven-strategy abstention evidence while Home displayed only recent signals.
- Added bounded scanner session counters in `research-workspace.ts`, initialized by `server.ts`, and projected them through `strategy-research.ts`, the dashboard decoder and Home. The panel uses the existing terminal refresh. The focused tests in `research.test.ts` and `TradingTerminal.test.tsx` and both application typechecks passed on `0388ba6` with local changes. Publication and live browser verification of the panel are pending. The rc.13 process and state were untouched. [Evidence and commands](TESTING_AND_ACCEPTANCE.md#rc13-running-session-and-scanner-activity)

## 2026-12-31 | Standalone rc.14 market evidence coverage

- Traced the 191 rc.13 candle and depth abstentions to a shared evidence gate and documented the limits of historical attribution. Updated `binance-chart-data.ts`, `binance-market-intelligence.ts` and `research-workspace.ts` for early 1m warmup, reuse-aware cache eviction, bounded gap retries, idle post-warmup depth and fair flat catalogue detail. Ten targeted fixture cases and the Market Engine typecheck passed on `0388ba6` with local changes.
- Verified `build-irkQhg`, staged and verified rc.14, and exercised its packaged engine and Home scanner assets without launching a listener. rc.13 stayed in place. Operator-started rc.14 market coverage and resource results are pending. [Evidence](TESTING_AND_ACCEPTANCE.md#rc14-market-evidence-and-scanner-activity)

## 2026-12-31 | High-activity discovery and structural guarded entries

- Added bounded market activity ranking and the `structure-activity-v1` policy for continuous experimental Spot and USDⓈ-M Futures paper. Spot and Futures executors recheck executable direction and drift before admitting a structural target. The existing capital and protection paths remain authoritative. Added directional 3m surge coverage and defended continuation, pullback and rejection setups without changing the seven-strategy registry.
- On `0388ba6` with local changes, twelve focused serial tests and the Market Engine, Dashboard and Shared Types typechecks passed. Verified and replayed all 13 frozen Spot windows with an actual second, same-confirmation depth sample for both variants. The sample gave three baseline Breakout closes and zero revised fills after the existing cost assumptions. No package or standalone session change. [Comparison and methods](TESTING_AND_ACCEPTANCE.md#high-activity-discovery-and-structural-guarded-entries)

## 2026-12-31 | Structural zero-fill diagnosis and independent activity evidence

- Added distinct offline replay rejection counters and structural evidence reasons without changing thresholds. Confirmed structural levels or protection governed 64 setup rejections. The remaining 71 intents all failed the price limit at the raw quote or after modeled execution stress. The Market Engine typecheck passed on base `0388ba6` with local changes.
- Collected five independent high-turnover gainer and loser windows with paired Spot books, plus a separate candle-only volatile sample. Verified rc.14 PUMPUSDT partial take-profit, fee-aware breakeven and final take-profit with read-only receipts. The reviewed Futures manifest is still missing and the available XAUT terms expired. No build, package or session control. [Evidence](TESTING_AND_ACCEPTANCE.md#structural-replay-gates-independent-coverage-and-pump-settlement)

## 2026-12-31 | Independent reconfirmation and three-contract Futures preflight

- Added scoped rejection of obsolete entry confirmations and a causal multi-timeframe target search. Recovered two conditional setups in a new 108-pair chronological holdout. The existing stressed limit rejected every variant's intents. Spot and both Futures sides retain the existing risk and protection checks.
- Reused the Binance read-only service in a scoped console mode to review STRKUSDT, HOMEUSDT and ICNTUSDT without starting a listener. Staged their reviewed terms in a separate Development manifest and verified both directions at 1× and the stopped loader with expiry. No release or rc.14 change. [Evidence](TESTING_AND_ACCEPTANCE.md#independent-entry-reconfirmation-and-futures-screen)

## 2026-12-31 | Standalone rc.15 guarded paper and writer recovery

- Recovered two verified original-host markers after PID 9276 exited. The six database and journal hashes matched. Open Spot exposure, realized losses and recovery state were retained. Added explicit packaged writer-lock maintenance and verified Windows write-handle rejection and recovery on copies.
- Packaged canonical dashboard `build-9tIbX6`, guarded entry quote validation, multi-timeframe structure and existing profit protection in rc.15. The price-grid replay retained zero fills under 3 bps stress. Refreshed public checks for three scoped Futures contracts and installed their reviewed external terms. Closed the isolated smoke launcher with three preserved recovery positions and zero exchange requests. [Evidence](TESTING_AND_ACCEPTANCE.md#standalone-rc15-guarded-paper-and-recovery)

## 2026-12-31 | Spot stressed remainder sizing

- Read-only PUMPUSDT investigation confirmed a partial IOC entry and a gapped stop exit below the current 5 USDT filter. Added stressed remainder sizing and specific exit refusal diagnostics in Development. Nine focused cases and the Market Engine typecheck passed. Existing paper exposure remains monitored for a legal executable price. [Evidence](TESTING_AND_ACCEPTANCE.md#rc15-pumpusdt-pending-exit-and-partial-sizing)

## 2026-12-31 | Spot partial IOC and audited residual analysis

- Added a second exit stress allowance to the fee-adjusted minimum-notional check for depth-limited simulated Spot buys and their adaptive retries. The captured PUMP-sized fill fails before booking under the new rule. Added explicit guarded residual analysis that retains the on-ledger position, recovery latch and entry lock. Focused Engine and Dashboard fixtures passed. rc.15 was left untouched. [Evidence](TESTING_AND_ACCEPTANCE.md#partial-ioc-entry-and-residual-analysis)

## 2026-12-31 | Standalone rc.16 guarded Spot residual quarantine

- Added explicit paper-only authorization after current ledger and execution-receipt reconciliation. Reserved the full marked downside while preserving open positions and legal exit monitoring. The affected checks passed for a denied ambiguous receipt, denied loss budget, admitted unrelated Spot fill and restart recovery. Packaged and verified rc.16. The existing launcher and state were left intact. [Acceptance](TESTING_AND_ACCEPTANCE.md#standalone-rc16-paper-residual-quarantine)

## 2026-12-31 | Standalone rc.17 isolated paper cohort risk

- Bound three fixed-at-creation loss limits and high-water marks to a separate paired cohort. Added synchronous Spot and Futures risk charges with post-fill headroom checks, the marked Futures downside calculation, explicit Home reporting and a dedicated standalone profile with backup and recovery. Six focused engine cases, one Home case, both typechecks and package verification passed. The prior expanded profile was left in place for PUMP recovery. [Acceptance](TESTING_AND_ACCEPTANCE.md#rc17-isolated-paper-cohort-risk) · [Operator launch](CURRENT_HANDOFF.md#standalone-rc17-isolated-paper-cohort)

## 2027-01-01 | Guarded Futures joins after evidence recovers

- Observed WLDUSDT enter Spot after the operator's zero-entry snapshot. Confirmed a stopped Futures runtime could pass current admission preflight while it remained outside the active session scope. Added bounded Futures warmup with a scope-aware entry guard and exposed the reviewed capital screen without requiring a chart selection. Four focused tests and the Market Engine typecheck passed. rc.17 continued running without a release change. [Evidence](TESTING_AND_ACCEPTANCE.md#rc17-parked-futures-and-spot-admission)

## 2027-01-01 | Overnight reconciliation and standalone rc.18

- Reconciled the rc.17 WLDUSDT stop on copies and separated strategy abstentions, inventory-only signals and execution attempts. Verified product-separated gainers/losers and guarded Futures LONG and SHORT through existing execution and protection. Engine typecheck, five focused tests and package verification passed. Reused the dashboard and retained the operator ledgers and writer markers. [Acceptance](TESTING_AND_ACCEPTANCE.md#rc18-overnight-and-guarded-futures-acceptance)

## 2027-01-01 | Fast-volume timeframe research

- Verified the existing 15m admission restriction and added a separate default-off 1m guarded research variant. Normalized impulse against prior ATR and executable spread, and retained the same depth, structural and price-limit gates. The six-window recorded Spot comparison found four fast BUY intents and no fast fills. Preserved rc.18 and deferred publication. [Evidence](TESTING_AND_ACCEPTANCE.md#fast-volume-timeframe-research)

## 2027-01-01 | Fast-entry stress and independent Futures evidence

- Separated the raw signal quote from the tick-rounded cap and modeled fees and stressed loss at that cap. Five focused tests and both affected typechecks passed. The matched Spot holdout rejected the corrected entries on structural economics. Archived Futures LONG and SHORT comparisons did not reach funded execution. [Evidence](TESTING_AND_ACCEPTANCE.md#fast-entry-execution-pricing-audit)

## 2027-01-01 | Funded-window comparison and standalone rc.19

- Prescreened legal lots, then compared fast and 15m strategy decisions on seven timestamped Spot and Futures windows with matched depth. No fills were observed. Added the cohort-only fast research switch and verified it in both staged launcher modes. Four focused cases, both typechecks and the published release manifest passed. [Evidence](TESTING_AND_ACCEPTANCE.md#rc19-capital-screened-fast-entry-replay)

## 2027-01-01 | rc.19 scanner follow-up in Development

- Added bounded expiry revisits, pre-admission outcomes, separate Surge evidence diagnostics, ranked detail selection receipts and freshness-first presentation. Focused serial Engine and dashboard checks passed. rc.19 continued unchanged. [Evidence](TESTING_AND_ACCEPTANCE.md#rc19-scanner-follow-up)

## 2027-01-01 | Standalone rc.20 publication

- Packaged the five scanner fixes after rc.19 closed. Verified the published artifact, Chromium navigation and the populated cohort backup, upgrade and rollback on copies. Seventeen focused tests and both typechecks passed. [Evidence](TESTING_AND_ACCEPTANCE.md#standalone-rc20-scanner-evidence)

## 2027-01-02 | Closed-candle pattern research

- Added the strategy gap matrix, opt-in top-down research projection, chart and candle formations, and staged SMC evidence. Matched guarded replay on frozen archives returned zero fills for baseline and pattern-conditioned variants. Twenty-five focused cases and the Engine typecheck passed. [Evidence](TESTING_AND_ACCEPTANCE.md#consolidated-pattern-research)

## 2027-01-02 | Standalone rc.21 pattern shadow

- Integrated manual public pattern capture, paired quote comparisons and bounded tapes. Attributed all 12 historical rejections, corrected shadow book timing and verified the package with an isolated STOPPED profile. Ten focused cases and both typechecks passed. Public forward acceptance remains open. [Evidence](TESTING_AND_ACCEPTANCE.md#standalone-rc21-pattern-shadow)
