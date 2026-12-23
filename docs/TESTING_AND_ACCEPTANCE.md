# Testing and acceptance

## Binance read-only account connectivity

Development source at `3a18315` with local changes. Both app typechecks passed. Twelve distinct focused engine cases and five dashboard cases passed. Verification covered the GET allowlist and sign/dispatch fixtures, permission rejection before balance reads, separate Spot/Futures state, Spot fee scope, Futures brackets and single-asset margin, unavailable and stale paths, loopback request scope, revision persistence and real-evidence versus paper-cap isolation. Dashboard cases verified manual refresh, stale display, one fetch per action and the existing Futures chart and navigation behavior. The PowerShell launcher passed parser validation. [Operator guide](BINANCE_READ_ONLY_ACCOUNT.md)

The original three research tape hashes and the guarded paper ledger SHA-256 matched their saved values. No operator credentials were loaded. No private request or trading session was started, and no dashboard build ran. The previous read-only preview remains on port 5173. A supervised operator read is required to verify actual Spot/Futures availability, fees and brackets. The tests verify that an unavailable Futures endpoint leaves execution locked and that insufficient or stale account evidence rejects a new planning amount.

## Unified dashboard and operator paper policy

Development base `e25b308` with local changes. Both app typechecks passed. Nine distinct focused engine cases covered paper policy validation, persistence, rejected preview writes, UTC close statistics, same-product account and receipt scope, monthly loss lock and normal drain, and existing safety paths. Nine dashboard cases covered the canonical shell, availability and demo labels, policy form revision, quote expiry, Futures marks and chart refresh, daily statistics and position virtualization. The initial Futures test fixtures assumed the old terminal query or wrong symbol. The scoped query and authoritative fixture instrument were corrected and the directly affected checks passed. [Development log](DEVELOPMENT_LOG.md)

The previous read-only launcher closed cleanly. The canonical preparation command compiled once and verified `build-Gh3fTZ` against the checkout and asset receipt. Headless Chromium visited all 11 routes through the approved sidebar at `127.0.0.1:5173`. All routes used one shell. Chromium reported no page exceptions. The preview remained STOPPED, both paper profiles were disabled, and the restored shadow workspace remained idle with zero attempts or saves. Fixture values were tagged DEMO DATA. No paper ledger was opened by the preview, and no exchange account request, feed or trade ran. [Browser receipt](../tmp/operator-workspaces-verification/browser-receipt.json)

[Home](../tmp/operator-workspaces-verification/home.png) · [Spot](../tmp/operator-workspaces-verification/spot.png) · [Futures](../tmp/operator-workspaces-verification/futures.png) · [Settings](../tmp/operator-workspaces-verification/settings.png)

Verified policy mutations used temporary paper ledgers in offline tests. The read-only preview displayed unavailable authenticated balances and denied policy editing. Actual Binance account balances, authenticated allocation, external notifications, real-market policy behavior and historical unrealized series with no recorded marks remain unavailable or pending. No fixtures were added to paper performance history. [Operator procedure](TRADING_SESSION_RUNBOOK.md#development-operator-paper-policy)

## Unified trading intelligence and breakout comparison

Development base `111b703` with existing local changes. The research projection was checked with confirmation-time, six-rule direction/ranking, market pagination, existing guarded expiry, read-only API, global attribution, conditional RSS, manual refresh opt-in, observed reaction, adverse-cost scenario and monotone protection cases. Fourteen distinct focused engine cases passed. Both package typechecks passed. Two dashboard cases verified expired context and decoding/display of authentic source attribution with a signed observed return. These used fixtures. The served `build-nHx3mi` was left on the earlier read-only preview. No Vite build, service restart, WebSocket session, new shadow run, paper order or account access ran in this batch.

The bounded independent historical replay used 180 Binance Spot BTCUSDT one-minute bars on 2026-08-01 from 00:00 to 03:00 UTC. Binance public candle and rule receipts were held with a 7,423,094-byte Tardis public book-five archive, SHA-256 `81b1ab15e3f48bd20507593696119e4e8c3d5e0d04502e48c2eeb62d448bca55`. The reader examined 51,122 rows and accepted 180 fresh sampled books. A predeclared 70/30 split gave 54 held-out bars. The costs are 0.10% estimated taker fee per leg, 3 bps adverse slippage and 20 USDT modeled capital. Current venue rules are retrospective assumptions. [Predeclaration](../tmp/unified-intelligence-20261223/predeclared.md) · [Comparison report](../tmp/unified-intelligence-20261223/BTCUSDT-2026-08-01-breakout-comparison.json)

| Independent scope | Held-out closes | Net USDT | Drawdown USDT |
| --- | ---: | ---: | ---: |
| BTC breakout v1 | 1 | −0.050176253534 | 0.050176253534 |
| BTC breakout v2 experimental | 1 | −0.050176253534 | 0.050176253534 |
| BTC SMC v1 | 1 | −0.050176253534 | 0.050176253534 |
| BTC trend, mean reversion, momentum, volatility v1 | 0 each | 0 each | 0 each |

Both breakout versions signaled four BUY and one SELL in the held-out period. Forty-nine rows missed technical entry conditions. SMC signaled ten BUY and three SELL with one close. The four remaining rules abstained on all 54 held-out bars. The seven independent simulations can overlap in market time and their P&L does not represent a combined portfolio. Across 56 previously recorded BTC forward observations, v1 and v2 each closed two trades with +0.406077034513 USDT closed net and 0.0761124 USDT sampled drawdown. v2 filtered the third v1 entry in the diagnostic. The actual saved BTC breakout v1 position remains open with the original shadow tape. The three original tape SHA-256 digests matched the previous evidence. The report retains the legacy index and confers zero qualifying reviewed paper closes. New independent Futures performance or funding-parity evidence was not observed.

At 08:28 UTC the bounded publisher check accepted Federal Reserve and AWS RSS. SEC did not return a usable feed. NVIDIA returned HTTP 200 and exceeded the default byte budget. A bounded range check measured 540,796 bytes, and at 08:32 UTC a single rerun accepted the feed with its 576 KiB source limit. No current scoped event or observed market reaction appeared in the publisher pass. Fixture coverage verifies those fields and the unavailable path. [Publisher check](../tmp/unified-intelligence-20261223/publisher-check.json) · [NVIDIA verification](../tmp/unified-intelligence-20261223/publisher-nvidia-after-budget.json)

The guarded research ledger matched its prior SHA-256 `020784a06ff019dbff1629ce3fbeeb2bcc09c10eaa353132ca6df02bc56feeb7` without opening SQLite. The pre-existing read-only preview remained the only listener on port `5173` in the final check. Focused commands and the offline replay are recorded in the development log and research guide. Experimental v2 has no approval or demonstrated edge. Supervised paper fills, reviewed forward evidence, automatic protective-order adjustment and public Futures parity remain pending. [Operator procedure](RESEARCH_WORKSPACE.md#compare-experimental-breakout-with-the-baseline)

## Supervised Binance paper acceptance

### Stage 1 preparation on 2026-12-23

Development checkout base `91ad170`. The Stage 1 scope is a manual one-minute Binance Spot and USDⓈ-M Futures market session with both automation flags off. Stage 2 needs a separate approval after Stage 1 acceptance.

| Result | Observation |
| --- | --- |
| PASS | `node --import tsx ../../tmp/prepare-supervised-paper-ledgers.mts` from `apps/market-engine` verified the checkout prebuild `build-6KdQsO` without compiling. The same offline preparation used the existing ledger constructors to initialize `tmp/session-validation-cV76cl/spot.sqlite` and `futures.sqlite`. Both accounts were stopped with 20 USDT each, USD 50 configured ceiling, zero positions, fills and receipts, zero fees and realized P&L, and zero Futures funding. Both writer markers released. |
| PASS | Enter in the original Production preview launcher returned exit code 0 and reported `ArbiX API closed. No paper ledger was opened.` The preview process and port 5173 listener were absent afterward. Production had no paper ledger changes. |
| PASS | One idle resource sample at 01:01:08 UTC+06 found 2.124 GiB available RAM and 32.5% host CPU over the preceding second. This is preparation evidence. Running-session resource usage remains unobserved. |
| FAIL | Required reviewed input bundle was unavailable. The `tmp/approved-paper-inputs` folder did not exist and no reviewed Futures terms/plan, Spot fee and enrollment configuration, or paired catalogue/research bundle was identified in the inspected Development inputs. Binance marks its Futures commission and leverage bracket endpoints as signed account data. Public schema examples do not establish applicable rates or maintenance brackets. [Binance USDⓈ-M account API](https://developers.binance.com/en/docs/catalog/core-trading-derivatives-trading-usd-s-m-futures/api/rest-api/account#notional-and-leverage-brackets-user_data) |
| NOT OBSERVED | Development launch, operator Start, public Feed/API connectivity, live candles, indicators, SMC, strategy analysis, runtime resource use, timed Stop and post-session reconciliation. There were no trial trades or market requests. Stage 2 remains pending. |

Reuse the two untouched, flat Development ledgers after the operator identifies the reviewed local bundle. Verify the configured product scope, current evidence, automation OFF and STOPPED before asking the operator to Start. [Supervised procedure](TRADING_SESSION_RUNBOOK.md#bounded-supervised-paper-validation)

### Stage 1 supervised ETH/USDT observation on 2026-12-23 local time

**PASS for the approved observation scope on Development base `91ad170`.** Spot used the paper market runtime with automation off. USDⓈ-M ETHUSDT used public Markets detail with the Futures paper profile disabled. Evidence is in `tmp/stage1-observation-20261223-eth`.

| Result | Observation |
| --- | --- |
| PASS · Preflight | The prepared catalogue had expired. Seven sequential unsigned public REST GETs returned 200 and produced the refreshed scoped bundle at 19:09:54 UTC. The verified `build-6KdQsO` loaded on port 5173 without rebuilding. The initial projection showed STOPPED, both automation flags off, no Futures paper control, zero open positions or entries and 20 USDT Spot balance under the configured USD 50 cap. The 20 USDT Futures ledger remained parked. |
| PASS · Explicit Start and timed Stop | The operator manually used Dashboard Start and reported that the dashboard worked after Start. ETH/USDT Spot connected and synchronized. The session recorded 19:11:23.727 UTC to its 19:12:23.727 UTC deadline with a one-entry maximum. The first DRAINING sample was at elapsed 60.894 s and SAFE_TO_EXIT at 61.900 s. No safety Stop or trial retry was issued. |
| PASS · Public market detail and analysis | Initial samples had missing candles and unavailable Futures depth. Later samples showed fresh live Spot and USDⓈ-M books and 90 live 5m candles per product, including 89 closed candles. Indicators and SMC were ready, with 24 Spot and 25 Futures structure events, and both regimes were LOW_VOLATILITY. All six advisory strategies per product abstained because technical entry conditions were unmet. The requested 15m context remained unavailable. |
| PASS · Dashboard channel and resources | 64 distinct timestamped terminal projections covered preflight through SAFE_TO_EXIT, including 60 RUNNING samples. Minimum available memory was 1.872 GiB and peak host CPU was 54.9% over this window. |
| PASS · Zero submissions, teardown and reconciliation | Zero session entries, durable fills, positions, P&L, fees, retained exposure or reservations. Enter returned launcher exit code 0 and confirmed API and paper SQLite close. Listener and writer markers released. Offline SQLite quick checks were OK. Spot reopened for reconciliation with 20 USDT and stopped control. The parked Futures main file matched its preflight SHA-256 and held 20 USDT with zero receipts, fees and funding. SQLite closed its empty sidecars. |
| FAIL | None for the approved observation scope. |
| NOT OBSERVED | Futures paper-runtime preflight, eligible entries, execution, funding settlement, 15m analysis context and simultaneous paired freshness. Spot and Futures samples were staggered. No independent browser inspection of live chart rendering ran. Stage 2 remains pending separate approval and applicable Futures terms and funding reconciliation. |

The session remained paper-only. No private endpoints, credentials, live orders or repeated tests were used. The original preparation receipts and both Development ledgers remain preserved.

### ETH/USDT isolated shadow research on 2026-12-23 local time

Development base `91ad170` plus the standalone CLI and shared replay changes. Evidence folder `tmp/ethusdt-shadow-research-20261223`. The worktree retained earlier Stage 1 documentation edits.

| Result | Observation |
| --- | --- |
| PASS | Seventeen bounded unsigned Binance Spot GETs returned 200. They provided current ETHUSDT TRADING rules, 480 contiguous 1m closed candles from 11:20 to 19:19:59.999 UTC on December 22, and five forward receipts with fresh books. The quantity grid and base minimum were 0.0001 ETH, the price tick was 0.01 USDT and the market minimum notional was 5 USDT. The 0.10% taker rate per leg and 3 bps adverse slippage were estimates. [Binance public REST](https://developers.binance.com/docs/binance-spot-api-docs/rest-api/market-data-endpoints) · [Published fee schedule](https://www.binance.com/en/fee/trading) |
| PASS | `historical-report.json` contains a 70/30 chronological split and three walk-forward folds for all six rules. Indicators were ready on 460 bars and SMC structure on 436. Each strategy abstained on all 144 held-out bars because historical depth was absent. |
| PASS | `shadow-report-1797967440000.json` covers five complete frames from 19:21:17.308 to 19:25:31.730 UTC. SMC returned two conditional BUY evaluations and modeled one later depth-backed BUY of 0.0135 ETH at 1474.4422 USDT. Estimated fee was 0.0199049697 USDT. Modeled SL/TP were 1457.053 and 1508.66925 USDT. The open shadow position carried forward through the fifth receipt. All five other rules abstained. |
| PASS | Nine focused serial Vitest cases passed and four nonmatching cases were skipped. Market-engine typecheck passed. Peak process RSS was 253,732 KiB for the historical report and 255,476 KiB for the final shadow replay. Available RAM spot samples during the last two successful captures were 2.312 and 2.239 GiB. No application launch, WebSocket, actual order or ledger open occurred. |
| FAIL | Stage 2 strategy approval prerequisites remain unmet. There were zero trades in the historical test and zero closed shadow trades. The Stage 1 catalogue remains observation-only. |
| NOT OBSERVED | Profitable held-out or forward samples, closed shadow P&L, a real-market protective exit, guarded paper submissions and Stage 2 runtime acceptance. The SMC entry fee is simulated and contributes no settled paper P&L. |

From `apps/market-engine`, ran `node --import tsx src/research/shadow-paper-cli.ts` with `capture-history`, `historical`, five successful `capture-shadow` invocations and `shadow` against `../../tmp/ethusdt-shadow-research-20261223`. A duplicate-minute forward invocation refused before any request. Ran `node ./node_modules/vitest/vitest.mjs run src/research/shadow-paper.test.ts src/research/research.test.ts --maxWorkers=1 --no-file-parallelism -t 'recorded|replay|shadow|held-out|timing|causal|six fixed'` and `node ./node_modules/typescript/bin/tsc --noEmit`. The first typecheck exposed untyped fixture payloads, which were corrected. No dashboard build or full suite ran.

### Depth-backed strategy research and Development cleanup

Development base `91ad170` plus the source cleanup and isolated research changes. The archive receipts and reports are under `tmp/binance-depth-research-20261223`. The historical sample covers 2026-12-01 from 00:00 to 03:00 UTC. Two public top-five-depth archives provided 180 usable book samples per symbol. The ETH file was 21,438,961 bytes and the BTC file was 19,248,402 bytes. Their SHA-256 digests and normalized input fingerprints are in the reports. Four unsigned Binance Spot REST requests retrieved matching 1m candles and current venue rules. Candle release and the use of current rules on historical data are explicit model assumptions. The runs use 0.10% estimated taker per side, 3 bps additional adverse slippage and 20 USDT of separate hypothetical cash per rule. [Binance public market data](https://developers.binance.com/en/docs/catalog/core-trading-spot-trading/api/rest-api/market) · [Provider provenance](https://docs.tardis.dev/historical-data-details/binance)

| Scope and strategy | Closed | Net USDT | Sampled drawdown USDT |
| --- | ---: | ---: | ---: |
| ETH/USDT held-out breakout | 1 | −0.130415395793 | 0.130415395793 |
| ETH/USDT held-out SMC | 4 | −0.195544772579 | 0.195544772579 |
| BTC/USDT held-out breakout | 1 | +0.162378756999 | 0.0540474 |
| BTC/USDT held-out SMC | 3 | −0.222058558967 | 0.222058558967 |
| ETH/USDT forward shadow SMC | 1 | +0.012034607657 | 0.0364046697 |

Both historical runs had 54 held-out bars per strategy and three walk-forward folds. Other strategy/scope combinations had zero closed trades. Three new public observations extended the original five-receipt ETH shadow tape. The original BUY remained the only entry. The hold-time rule requested exit after the gap. A later book filled the modeled SELL at 19:42:31.710 UTC at 1478.286381 USDT for 0.0135 ETH. Total modeled fees were 0.039861835844 USDT. There was no remaining shadow position. The eight receipts contain five complete strategy frames. Unsampled periods do not establish SL/TP behavior or actual drawdown. The final replay peaked at 263,644 KiB process RSS. [Research setup](RESEARCH_WORKSPACE.md#historical-depth-and-other-binance-spot-instruments)

| Result | Observation |
| --- | --- |
| PASS | Resumed ETH shadow from immutable receipts, closed without duplicating the entry and published `shadow-latest.json`. Both historical reports evaluated all six fixed rules on recorded depth. |
| PASS | Engine and dashboard `node ./node_modules/typescript/bin/tsc --noEmit` passed sequentially. Fifteen directly affected Vitest files passed 126 cases with one worker and file parallelism disabled. Coverage includes depth archive provenance, deterministic append/resume, preview controls and retired route absence, shutdown, market-rule filters, fees, and Spot/Futures paper sessions. |
| PASS | Legacy routes and non-Binance adapter sources were removed. The financial SQLite migrations and stale writer recovery are retained. Prior ledgers, receipts and the separate Production release were untouched. |
| FAIL | Stage 2 approval criteria remain unmet. No same-instrument strategy has 10 positive-aggregate held-out and five separately positive-aggregate paper trades. No promotion file was written. |
| FAIL | Checkout prebuild verification rejected `build-6KdQsO` after the lockfile changed. This is the expected stale-receipt behavior. No build or application launch ran. |
| NOT OBSERVED | Guarded Stage 2 automation, actual executed orders, contemporary historical fee/rule parity, account-specific commissions and real-market protective exits. |

Source accounting used tracked and nonignored code and launcher files under `apps`, `packages` and `scripts`, excluding docs, lockfiles, dependencies and temporary evidence. Counts were **212 files / 47,628 physical lines before** and **126 files / 19,832 lines after**. The engine source subset was **173 / 41,835 before** and **90 / 14,593 after**. Removed 93 tracked paths in total, including the three files of the unused `@arbix/exchange-interface` package. No external dependency was removed.

From `apps/market-engine`, ran the shadow CLI with `capture-shadow`, `shadow`, `capture-history` for BTC, and `archive-inputs` and `archive` for both pairs. Ran `node ./node_modules/vitest/vitest.mjs run` with the research, canonical API, Binance teardown, depth/order-book, configured fee and Spot/Futures session files listed in the worktree, plus `--maxWorkers=1 --no-file-parallelism`. The first archive attempt exposed an early stream-close error. The corrected bounded reader passed the archive regression. A retired venue in two order-book test fixtures and a Node type incompatibility were corrected before final typecheck.

### Multi-instrument strategy validation

Development base `aa4fef2` plus the validation index, Strategies panel and tests. Scope and outcomes are saved in `tmp/final-strategy-plan`. The predeclared rule was active Binance Spot rules and 24h quote volume above 10 million USDT. Captured Binance volume was 1,022.25M BTCUSDT, 472.54M ETHUSDT, 164.28M SOLUSDT and 65.19M XRPUSDT. Historical samples used the first three UTC hours on 2026-11-01 and 2026-12-01, two disjoint dates per instrument. Six newly acquired public CSV prefixes and the two preserved December archives supplied 180 valid book samples per window and 54 held-out bars per window. The existing rules, estimated 0.10% taker per leg, 3 bps adverse slippage and 20 USDT hypothetical cash per rule remained unchanged. Historical rule terms and candle release are modeled. [Recorded depth source](https://docs.tardis.dev/historical-data-details/binance) · [Binance Spot fee schedule](https://www.binance.com/en/fee/trading)

| Pair | Rule | Held-out closes | Net USDT | Expectancy USDT/trade | Worst sampled window drawdown USDT |
| --- | --- | ---: | ---: | ---: | ---: |
| BTC/USDT | Breakout | 1 | +0.162379 | +0.162379 | 0.054047 |
| BTC/USDT | SMC | 5 | −0.340454 | −0.068091 | 0.222059 |
| ETH/USDT | Breakout | 1 | −0.130415 | −0.130415 | 0.130415 |
| ETH/USDT | SMC | 4 | −0.195545 | −0.048886 | 0.195545 |
| SOL/USDT | Breakout | 1 | +0.111772 | +0.111772 | 0.084630 |
| SOL/USDT | SMC | 4 | −0.094593 | −0.023648 | 0.153250 |
| XRP/USDT | Breakout | 1 | +0.093564 | +0.093564 | 0.074455 |
| XRP/USDT | SMC | 5 | −0.355570 | −0.071114 | 0.300699 |

Trend following, mean reversion, momentum and volatility expansion each had zero closes in every held-out scope. All historical positions resolved. The three walk-forward folds remain in each report and are excluded from aggregate trade counts because they overlap the primary held-out sample. Scores remain unavailable for every scope because no strategy met the sample and net requirements. Positive breakout results are leads for further evidence only. Samples across instruments share periods and may be correlated.

| Result | Observation |
| --- | --- |
| PASS | All eight planned windows and five planned shadow sessions were indexed. Four new manually initiated snapshot rounds captured four fresh frames per pair from 19:56:05.071 through 19:59:09.928 UTC on December 22. The new sessions produced zero fills and zero open positions. The earlier ETH SMC shadow close remained +0.012034607657 USDT. There was no duplicated entry or pooled cross-instrument trade count. |
| PASS | Available RAM sampled before each round ranged from 2.25 to 2.80 GiB. The largest measured shadow replay RSS was 258,892 KiB. Capture used sequential public REST with no service or trading ledger. |
| PASS | Engine and dashboard typechecks passed. Two filtered engine cases passed, with eight outside the filter skipped. One dashboard decoding and rendering case passed. Tests checked same-scope aggregation, exclusion of open costs from closed expectancy, duplicate input rejection, read-only approval isolation, and instrument selection in the Strategies panel. |
| PASS | Fastify in-process injection served the actual saved index with 24 unapproved rows, eight historical windows and five shadow sessions. Preview rejected a replay mutation with HTTP 409. The check opened no listener, feed or ledger. |
| PASS | Compiled dashboard bundle `build-cm0j2e` once and verified its checkout receipt and artifacts. No application launch or browser run was needed to produce the verified bundle. |
| FAIL | Promotion criteria and Stage 2 readiness remain unmet. The largest same-instrument historical close count is five and the only positive forward close remains an isolated shadow outcome. No strategy was promoted. |
| NOT OBSERVED | Guarded paper execution, live protective order behavior, actual account fees, historical rule parity and performance over broader regimes. |

Commands ran from `apps/market-engine` using the shadow CLI modes `capture-history`, `capture-shadow`, `archive-inputs`, `archive`, `shadow` and `index`. Used `node ./node_modules/typescript/bin/tsc --noEmit` from both packages and `node ./node_modules/vitest/vitest.mjs run` with `--maxWorkers=1 --no-file-parallelism`. The engine files were `src/research/validation-progress.test.ts` and `src/research/research.test.ts` with the filter `validation|aggregates|research API`. The dashboard file was `src/pages/StrategyResearch.test.tsx`. Built with `node --import tsx src/api/prepare-paper03-dashboard.ts` and verified with the same command plus `--verify`. [Preview procedure](RESEARCH_WORKSPACE.md#save-a-validation-batch-and-open-the-strategies-preview)

### Dashboard forward shadow session verification

Development base `aa4fef2` with the saved validation index and operator workflow changes. The prior evidence index was preserved. No public Binance request, new market result or guarded order was generated during this implementation.

| Result | Observation |
| --- | --- |
| PASS | Nine focused serial engine tests. Mock Binance scope used only scoped public exchange rules and volume plus shared chart and depth reads. Low 24h liquidity was excluded. Captures persisted in an isolated fixture directory, restored idle, absorbed resumed observations without duplicates and discarded pre-Stop pending entries. |
| PASS | In-process operator route checks verified explicit Start, cancellation and Stop, read-only preview rejection and cross-origin rejection. No API listener or financial ledger was opened by the tests. |
| PASS | Two focused dashboard tests verified decoding, real approval status separated from simulated results, Start and Stop rendering, active-session gating and the default breakout scope. Market-engine and dashboard typechecks passed. |
| PASS | The original preview held the checkout lock and initially refused preparation. The operator closed it. The guarded preparer then compiled `build-1n0vCI` once and the separate `--verify` call passed. No new listener was opened. |
| NOT OBSERVED | The new dashboard capture path against Binance public data, sustained resource use, and Stage 2 acceptance. Fixture results remain offline evidence. |

From each affected package, ran `node ./node_modules/typescript/bin/tsc --noEmit`. From the engine, ran `node ./node_modules/vitest/vitest.mjs run src/research/shadow-session.test.ts src/research/shadow-paper.test.ts src/research/validation-progress.test.ts --maxWorkers=1 --no-file-parallelism`. From the dashboard, ran the same Vitest command with `src/pages/StrategyResearch.test.tsx`. The initial typecheck exposed a fixture timer Promise type mismatch that was corrected before final checks. Bundle preparation used `node --import tsx src/api/prepare-paper03-dashboard.ts`, then the same command with `--verify`. [Operator procedure](RESEARCH_WORKSPACE.md#run-and-resume-shadow-research-from-the-dashboard)

### Shadow position monitoring and validation progress

Development base `a378c38` plus the monitoring changes. The operator reported a successful four-minute session. Before the previous launcher closed, the read-only status showed a stopped session, 12 attempts and 12 persisted observations. The BTC breakout tape has six observations across its saved sessions. Its open BUY used recorded update `105871312275` at 2026-12-22 20:23:01.769 UTC. The replay emitted exactly one entry of 0.00043 BTC at 45,578.679503 USDT and zero closed trades. It preserved SL 45,038.36532 and TP 46,679.43936 USDT.

| Result | Observation |
| --- | --- |
| PASS | In-process restore of the actual BTC tape showed idle, the original position, three chart overlays, one BTC held-out breakout close, zero reviewed forward paper closes and no approval or execution eligibility. The BTC file SHA-256 remained `929cc72479130c8a73c1fc73b3ff1ccddf4055bda8b3194e58c86be96a26456c`. No listener, market request or tape write took place. |
| PASS | The last recorded BTC bid was 45,554.56 USDT. The estimated full-depth liquidation net was −0.055429340978 USDT including estimated exit fee and slippage. Recorded simulated fees were 0.019598832186 USDT, sampled drawdown was 0.029970218476 USDT, and closed net was zero. |
| PASS | Engine and dashboard typechecks passed, along with ten engine and three dashboard focused serial tests. Verified longer-window metadata refresh, per-observation bounds, deterministic entry recreation, chart and monitoring data, and saved validation aggregation. |
| PASS | Compiled `build-mSwpgB` once and verified its checkout receipt. The build did not open port 5173. |
| NOT OBSERVED | A new public session through the monitoring build, live longer-window refresh, a later BTC protection or continuation exit, and guarded Stage 2 acceptance. Stage 2 remains blocked. |

From each affected package, ran `node ./node_modules/typescript/bin/tsc --noEmit`. Engine Vitest files were `src/research/shadow-session.test.ts`, `src/research/shadow-paper.test.ts` and `src/research/validation-progress.test.ts`. Dashboard Vitest file was `src/pages/StrategyResearch.test.tsx`. Used `node ./node_modules/vitest/vitest.mjs run` with `--maxWorkers=1 --no-file-parallelism`, then prepared the dashboard once with `node --import tsx src/api/prepare-paper03-dashboard.ts` and verified with `--verify`. [Operator procedure](RESEARCH_WORKSPACE.md#run-and-resume-shadow-research-from-the-dashboard)

### Operator shadow evidence review and independent holdout extension

Development base `a378c38` plus local review and integration changes. A read-only status check of the operator's existing session showed 93 saved observations from 93 attempts between 2026-12-22 20:42:36.412 and 21:12:36.412 UTC. Across three saved tapes, the 126 total observations included all earlier samples. The original tapes retained their SHA-256 digests. The new reports and receipt paths are in `tmp/shadow-evidence-review-20261223`.

| Spot scope | Breakout held-out closes / net USDT | Breakout operator shadow closes / net USDT | SMC held-out closes / net USDT | SMC operator shadow closes / net USDT |
| --- | --- | --- | --- | --- |
| BTC | 1 / +0.162378756999 | 2 / +0.406077034513 | 5 / −0.340453502917 | 1 / −0.065332301176 |
| ETH | 1 / −0.130415395793 | 0 / — | 4 / −0.195544772579 | 0 / — |
| SOL | 1 / +0.11177170914 | 1 / +0.0150971301 | 5 / −0.154559894866 | 1 / −0.07858095804 |
| XRP | 1 / +0.093563562677 | 1 / +0.0002589756 | 5 / −0.355570290439 | 1 / −0.067169582662 |

The combined index also retains the earlier ETH SMC CLI shadow close at +0.012034607657 USDT. SOL breakout, SOL SMC and XRP SMC remain open in shadow. The 12 historical windows include the four October 1 UTC 00:00–03:00 windows declared before capture and evaluation. All six v1 strategies ran in each scope with the previous 70/30 chronological split, 20 USDT budget, 0.10% estimated taker fee and 3 bps adverse slippage. The extension contributed 54 held-out bars to each instrument and no breakout closes. The October SOL SMC run remains unresolved. This batch used 180 sampled books per window from public archive files, with current rules used as a historical modeling assumption. No empty or unfavorable scope was dropped. [Public historical depth source](https://docs.tardis.dev/historical-data-details/binance)

| Result | Evidence |
| --- | --- |
| PASS | Reconstructed seven individual shadow round trips with observed entry and exit, signed net, fee assumptions, gaps and stable evidence hashes. Each case remains separately reviewable. The combined index retains eight shadow reports and prevents overlaps with the current journal from adding duplicate closes. |
| PASS | Listener-free `GET /terminal/research` injections from the saved directory restored all three positions in idle, confirmed no double-counted breakout closes, and displayed zero reviewed credits and no approvals across all 24 indexed scopes, including ETH with no operator tape. The catalogue projection used the receipt timestamp. The CLI listed all seven pending cases. The three original tape digests were unchanged before and after. |
| PASS | The independent catalogue snapshot replaced fixture input for the reviewed scopes at capture. Scoped exchange metadata, 24-hour turnover and 20-level depth were observed in six bounded unsigned Binance requests. BTC and ETH passed the existing regular fee and resource scope; SOL and XRP returned `fee-unavailable` and `resource-budget-denied`. All four instruments were TRADING with 5 USDT minimum notional. The snapshot is time-limited and expires at 2026-12-22 21:25:35.169 UTC. Current account-specific rates remain unverified. [Binance Spot filters](https://developers.binance.com/en/docs/products/spot/filters) · [Published regular rates](https://www.binance.com/en/fee/trading) |
| PASS | Both affected package typechecks passed. Eight serial engine cases covered individual review binding, rejected paper credit, scope, chronology and catalogue rejection. Three serial dashboard cases passed, including per-instrument reviewed-paper counts that stay distinct from shadow metrics and operator approval. |
| BLOCKED | All seven cases awaiting individual review are snapshot shadow cases without guarded fill and fee reconciliation. There are 0 qualifying reviewed forward paper closes, no evidence-qualified strategy and no operator approval. The existing running dashboard remained on the fixture catalogue. No build, launcher restart, new shadow capture, guarded paper session or orders were initiated. |

From `apps/market-engine`, ran `node ./node_modules/typescript/bin/tsc --noEmit` and `node ./node_modules/vitest/vitest.mjs run src/research/forward-evidence-review.test.ts src/research/validation-progress.test.ts src/market/binance-catalogue.test.ts --maxWorkers=1 --no-file-parallelism`. From `apps/dashboard`, ran `node ./node_modules/typescript/bin/tsc --noEmit` and `node ./node_modules/vitest/vitest.mjs run src/pages/StrategyResearch.test.tsx --maxWorkers=1 --no-file-parallelism`. The current launcher was left undisturbed. Prepare the next dashboard bundle once after it closes. [Review and catalogue commands](RESEARCH_WORKSPACE.md#review-individual-shadow-closes-and-refresh-eligibility)

### Isolated guarded BTC Spot paper research

Development base `dff3832` with local guarded research changes. The experimental BTC/USDT breakout v1 profile uses a distinct 20 USDT SQLite ledger and the existing Spot paper runtime. Only explicit dashboard Start arms the profile. Guarded fills, fees, protection, partial/recovery exits and settlement carry their own evidence. Each case requires independent review and supplies zero automatic approval credit.

| Status | Evidence |
| --- | --- |
| PASS | Serial fixture coverage verified mandatory limits, preflight refusal and cancellation before feed startup, fresh BTC-only catalogue scope, unchanged approved controls, partial entry and exit through the existing executor, base and quote fees, loss gates, segregated sub-grid commission residue, durable restart recovery and cross-profile SQLite refusal. |
| PASS | Both package typechecks and two targeted dashboard control tests passed. The UI identifies the isolated portfolio, shows research position data and closed results, and requires explicit Start. |
| PASS | One Vite build was prepared and verified as `build-QLdOK3`. The canonical dashboard started with a single loopback listener on 5173. Read-only API checks confirmed STOPPED, 20 USDT available, no Futures profile, zero positions, reservations or entries, market readiness false and live execution locked. The preserved validation snapshot returned 1 held-out and 0 reviewed BTC breakout closes. |
| PASS | The declared September 1 UTC 00:00–03:00 holdout used one public 8 MiB range and matching Binance public rules and candles. All six v1 strategies ran on 180 fresh sampled books with 54 held-out evaluations. Breakout added zero closes. SMC added one at −0.045109931763 USDT. The refreshed index preserves 13 historical windows and eight shadow reports. BTC breakout remains **1/10** with +0.162378756999 USDT; the reviewed forward count remains **0/5**. [Archive provider](https://docs.tardis.dev/historical-data-details/binance) |
| NOT OBSERVED at preparation | Manual supervised Start, feed synchronization, public-book paper fills and profitability on this profile, independent trade review and both strategy and Stage 2 acceptance. The later supervision and reconciliation are recorded below. |

From `apps/market-engine`, used `node ./node_modules/typescript/bin/tsc --noEmit` and `node ./node_modules/vitest/vitest.mjs run` with `--maxWorkers=1 --no-file-parallelism` for `src/sessions/paper-session.test.ts`, `src/spot/spot-paper-runtime.test.ts` and `src/market/binance-catalogue.test.ts`. The first runtime check exposed a fixture writer-lock ordering error. The corrected runtime file then passed 18/18. From `apps/dashboard`, ran `node ./node_modules/typescript/bin/tsc --noEmit` and `node ./node_modules/vitest/vitest.mjs run src/pages/TradingTerminal.test.tsx --maxWorkers=1 --no-file-parallelism -t "bounded Start|optional limits"`. [Operator and export commands](TRADING_SESSION_RUNBOOK.md#supervised-btc-guarded-paper-research)

### Guarded research Stage 1 reconciliation

Development base `dff3832` with the previously prepared guarded research changes, bundled in `build-QLdOK3`. Final read-only loopback status and launcher output confirmed the operator's timed, flat session. A read-only SQLite inspection used a byte-identical scratch copy of the original checkpoint after all writer handles closed. The original SHA-256 remained `020784a06ff019dbff1629ce3fbeeb2bcc09c10eaa353132ca6df02bc56feeb7`.

| Result | Evidence |
| --- | --- |
| PASS | Final Start timestamp 2026-12-23 04:06:03.805 UTC, admission deadline 04:09:03.805 UTC, duration 180 seconds. The final API state was `SAFE_TO_EXIT` with reason `Session duration reached.`, one-entry limit, zero entries and zero exposure. The API records the admission deadline and does not emit an exact teardown timestamp. |
| PASS | Launcher output recorded BTC feed connection and synchronization. Two eligible public catalogue receipt sets remain saved in the research directory. The later receipt shows BTC/USDT TRADING, 5 USDT minimum notional and the public estimated fee profile. The final three-minute interval is verified from the session snapshot. The earlier interval's outcome was unavailable. |
| PASS | Enter in the original launcher printed `ArbiX API and paper database closed.` and exited 0. The listener, original PID, checkout writer marker, ledger writer marker and WAL/SHM sidecars were absent after shutdown. |
| PASS | Original Spot budget and cash remained 20 USDT. Realized P&L and fees were zero. The final API showed zero reservations. Persisted control was `stopped`; the ledger had zero positions, fills and research fill receipts. SQLite quick check and foreign-key checks passed. |
| PASS | Final research signal had expired and projected `abstain` with null side, entry, SL, TP, rank and net estimate. Research evidence ages with the book and closed-candle inputs. Screening ended when the session stopped. |
| FAIL on the served build | Home's paper watchlist printed the diagnostic BUY direction even though entry, SL and TP were unavailable and the reason was `Spot engine stopped.` The row had no execution control. Source correction masks stopped/expired levels and shows **No active setup** or **Abstain**, using the actual evidence deadline in the dashboard. No rebuilt bundle or new session was opened for the correction. |
| PASS offline | Both relevant package typechecks and three focused serial regressions verified inactive Spot levels, guarded decision masking and expiry of already rendered levels without a server refresh. |
| NOT OBSERVED | Paper entry, fill, SL/TP execution, reviewed profit or approval evidence. BTC breakout stays 1/10 held-out and 0/5 reviewed forward paper. Approved ETH Stage 2 remains blocked. |

Read the existing `/api/terminal` and `/api/terminal/research` endpoints before sending Enter. Checked listener and writer release with the local Windows tools, and read the original SQLite account and fill/position counts from the verified copy. No additional build, session, market request or trade was started during reconciliation. [Operator procedure](TRADING_SESSION_RUNBOOK.md#supervised-btc-guarded-paper-research)

From each affected package ran `node ./node_modules/typescript/bin/tsc --noEmit`. From the engine ran `node ./node_modules/vitest/vitest.mjs run src/research/research.test.ts src/spot/spot-paper-runtime.test.ts --maxWorkers=1 --no-file-parallelism -t 'earlier market evidence expiry|clears Spot watchlist'`. The first run exposed two fixture assumptions about catalogue scope and the fallback strategy. After correcting the fixtures, both tests passed. From the dashboard ran `node ./node_modules/vitest/vitest.mjs run src/pages/StrategyResearch.test.tsx --maxWorkers=1 --no-file-parallelism -t 'independently expires'`. One test passed.

### Canonical dashboard expiry browser verification

Development commit `111b703`. The prior dashboard receipt reported changed inputs. One Vite compilation published `tmp/arbix-paper-03-dashboard/build-U7VsVt` and checkout verification passed.

| Result | Browser evidence |
| --- | --- |
| PASS | Chromium rendered a current BUY, a current SELL, and an already-expired opportunity. The expired row showed **No active setup** with unavailable entry, SL and TP. The two current rows changed to that state at the fixture deadline without a new signal revision. |
| PASS | The three expired research decisions showed **Abstain** on Home and Strategies. |
| PASS | Home, Markets, Spot, Futures, Positions, Strategies, News, Backtesting, Performance, Risk Management and Settings rendered. Positions loaded chart entry, exit, SL and TP overlays. No unhandled browser errors were observed. |
| PASS | Chrome intercepted 27 requests at the canonical URL, serving the verified JS and CSS and deterministic fixture responses. ArbiX and its API were never launched. Port 5173 remained free, the browser closed, and the reconciled ledger SHA-256 matched Stage 1. No exchange connection, order or automation was involved. |

From `apps/market-engine`, ran `node --import tsx src/api/prepare-paper03-dashboard.ts --verify`, `node --import tsx src/api/prepare-paper03-dashboard.ts` once, then `--verify` again. Ran `node --import tsx ../../tmp/dashboard-expiry-browser.mts build-U7VsVt`. An initial browser harness check queried a table before fixture rendering finished. The corrected harness reused the same bundle. No unit tests or typechecks were repeated. [Browser results](../tmp/dashboard-expiry-build-U7VsVt.json) · [Read-only preview instructions](CENTRAL_APPLICATION_RUNBOOK.md#prepare-and-launch)

### Extended Spot shadow research preflight

Development base `111b703` plus documentation updates. Prepared a 15-minute operator-controlled session on BTCUSDT, SOLUSDT and XRPUSDT using verified `build-U7VsVt`, the original `tmp/operator-shadow` tapes and `tmp/guarded-spot-holdout-20261223/validation-index.json`.

| Result | Evidence |
| --- | --- |
| PASS | The existing bundle passed verify-only. The canonical listener opened idle with zero attempts, zero saves and no Start timestamp. The two paper profiles and public Markets reads were off. No paper or Futures controls, paper ledger, trade or exchange connection were opened. |
| PASS | Read-only terminal and research responses restored SOL breakout, SOL SMC and XRP SMC, with 90 recorded candles and entry, SL and TP overlays per position. Last bids and unrealized estimates reflect the saved book. All three original tape digests and the guarded BTC paper ledger digest matched prior evidence. |
| PASS | The dashboard exposes 18 strategy scopes across the three instruments, 13 independent held-out windows and eight archived shadow reports. Baseline operator tapes show four breakout closes at +0.421433140213 USDT and three SMC closes at −0.211082841878 USDT, as historical simulated net. All reviewed-paper counts are zero and all scopes remain unapproved. |
| PASS | Initial launch gates stopped on a low RAM reading. Independent Windows and Node measurements agreed on 6.503 and 6.476 GiB available respectively at the successful idle launch, above the existing 1.5 GiB threshold. The operator retains the CPU and lag Stop controls for the later session. |
| NOT OBSERVED | Manual 15-minute Start, new public observations, new closes or changed P&L. No historic or forward outcomes were added, and no tests or builds were repeated. |

Ran `node --import tsx src/api/prepare-paper03-dashboard.ts --verify` from `apps/market-engine`, the canonical launcher in shadow-only mode, read-only local `/api/terminal` and `/api/terminal/research` reads, plus recorded chart reads. The existing sampler uses closed one-minute candles, fresh depth, current trading rules, the 0.10% per-leg public fee estimate and 3 bps slippage. It skips duplicate evidence and infers no fills across gaps. A later run contributes forward shadow only. Use the existing 15-minute control and retain every outcome rather than replacing quiet sessions. [Operator procedure](RESEARCH_WORKSPACE.md#run-and-resume-shadow-research-from-the-dashboard)

### Shadow research reconciliation audit

Development base `111b703` plus the projection correction. The existing listener on `build-U7VsVt` showed a stopped session from 2026-12-23 04:35:10.725 through 04:50:10.725 UTC, with 42 saves from 48 attempts. The tapes independently confirm 14 new observations per pair and 56 total per pair. The 93 saves belong to the earlier 30-minute run.

| Scope v1 | Closed count | Closed net USDT | Strategy fees USDT | Sampled drawdown USDT | Open |
| --- | ---: | ---: | ---: | ---: | --- |
| BTC breakout | 2 | +0.406077034513 | 0.099038813688 | 0.0761124 | Yes |
| BTC SMC | 2 | −0.135590100795 | 0.098605232994 | 0.176714950587 | Yes |
| SOL breakout | 2 | −0.335918925810 | 0.079399189810 | 0.484997301882 | Flat |
| SOL SMC | 2 | −0.535476309810 | 0.079058729810 | 0.535476309810 | Flat |
| XRP breakout | 1 | +0.000258975600 | 0.039800784400 | 0.080498342080 | Flat |
| XRP SMC | 2 | −0.247080929212 | 0.098939204524 | 0.288238332934 | Yes |

The remaining twelve instrument/strategy scopes are flat with zero fills, fees, closed net and drawdown. The new BTC SMC close and the closes of the three previously open SOL breakout, SOL SMC and XRP SMC positions totaled −1.058080553849 USDT. All eleven closed simulations sum to −0.847730255514 USDT across independent strategy experiments. This sum is not account equity or paper-execution evidence.

| Open scope v1 | Quantity at entry price USDT | Last bid USDT | Est. unrealized USDT | Fees paid on this position USDT |
| --- | --- | ---: | ---: | ---: |
| BTC breakout | 0.00042 at 47344.209003 | 47375.35 | −0.032666320847 | 0.019884567781 |
| BTC SMC | 0.00041 at 47368.666338 | 47375.35 | −0.041926086161 | 0.019421153199 |
| XRP SMC | 25.6 at 0.76863052 | 0.7687 | −0.043474685696 | 0.019676941312 |

- **PASS.** The live Strategies summary, Shadow Positions selector, Home and paginated Positions exposed the same three open IDs and payloads. The default breakout selection shows one of those three. The separate DEMO portfolio displays fixture equity and the fixture Positions table has 100 rows. The saved validation table keeps archive results separate. An independently opened Strategies view can show an older snapshot until refreshed. The audit could not reproduce a disagreement between current API responses.
- **PASS.** Independent Decimal checks reconstructed each buy debit, sell credit, fee, cost basis, full-depth liquidation estimate and sampled per-strategy drawdown. The drawdown uses recorded bid marks and cash after fees already charged. It does not include a hypothetical exit fee on an open position. The latest BTC breakout book was sampled before its hold-limit exit intent became available. The simulator needs a later eligible book for that exit and did not infer a fill during the gap.
- **PASS.** The retained 42-observation prefixes replayed the same fills after appending the latest session. Two listener-free restores of the full tapes matched. Each instrument/strategy used each consumed book update once, kept at most one open simulation, and contributed each completed round trip once. The archived overlapping shadow reports added zero duplicate closes. Tape digests were unchanged. The 13 held-out windows and zero reviewed forward-paper counts remain separate.
- **CORRECTED IN SOURCE.** The served dashboard attributed scope-wide cumulative fees to each open position and rounded closed BTC breakout P&L by an extra 0.000000000001 USDT after a new entry. The corrected source uses fees paid by that position and rounds the exact completed-trade net once. It labels the selected strategy, archive and DEMO fixture scopes explicitly. The existing served bundle was left untouched.

Ran `node --import tsx ../../tmp/shadow-reconciliation-audit-20261223.mts` from `apps/market-engine`, comparing read-only loopback selectors with a listener-free restore. Both package typechecks passed. Four targeted engine tests covered exact closed net, overlap, resume and depth-backed fills. Four targeted dashboard tests covered all-strategy versus selected results, position fees and fixture views. No build, new session, feed or trade ran. [Local audit results](../tmp/shadow-reconciliation-audit-20261223.json)

### Read-only shadow preview browser verification

Development base `111b703` with the reconciliation changes and explicit preview-only tape loading. The previous launcher had released port 5173 before preparation. Exactly one Vite compilation published `build-nHx3mi` and the canonical verifier passed checkout identity, input fingerprint, asset fingerprint and referenced-file integrity. The version 2 receipt records artifact digest `3a435c57b9e41df5da2501bedd578e66010646a846df3089a66de4191d2ad053`.

| Result | Evidence |
| --- | --- |
| PASS | Chromium loaded the actual served preview on Strategies, Home and Positions. Each page rendered the same three positions and displayed corrected fees and strategy completed net with SHADOW and DEMO labels. Strategies displayed **Archived forward shadow** and a disabled **Start shadow** control. Positions displayed **DEMO fixture positions** separately. |
| PASS | BTC breakout fees and completed net were 0.019884567781 and +0.406077034513 USDT. BTC SMC was 0.019421153199 and −0.135590100795 USDT. XRP SMC was 0.019676941312 and −0.247080929212 USDT. All 18 scope summaries matched the independent reconciliation, with 11 completed simulations and eight separate archived reports. |
| PASS | The saved-tape preview reported idle, zero attempts and zero saves. The served API exposed no paper session or product controls. The launcher opened no paper ledger. The focused fixture test rejected both research and paper Start requests without invoking capture or writing the saved tape. |
| PASS | All three original tape SHA-256 digests matched the reconciliation baseline. The guarded paper ledger digest also matched. No feeds, trade executions, research session or automation started. |

From `apps/market-engine`, ran `node ./node_modules/typescript/bin/tsc --noEmit`, then `node ./node_modules/vitest/vitest.mjs run src/research/shadow-session.test.ts --maxWorkers=1 --no-file-parallelism -t 'restores saved shadow scopes'` for one passing test. Ran `node --import tsx src/api/prepare-paper03-dashboard.ts` once and `node --import tsx src/api/prepare-paper03-dashboard.ts --verify`. Launched the canonical read-only preview with the existing tape and index paths and ran `node ./tmp/shadow-preview-browser-check.mjs build-nHx3mi`. The browser check read the archive heading from the DOM to account for its CSS capitalization. No second compilation was needed. [Browser results](../tmp/shadow-preview-build-nHx3mi.json) · [Preview commands](CENTRAL_APPLICATION_RUNBOOK.md#preview-saved-shadow-research)

## Consolidated Task 4 release candidate

**Offline and browser verification on worktree base `c0b6c18`.** Chromium rendered the final self-contained release candidate on `127.0.0.1:5173` at 1440 × 1000. The observed Home page showed the demo equity chart, green and red P&L, the conditional watchlist with stop and target levels, and separate unavailable persisted statistics. Browser navigation covered all eleven pages. The position chart rendered simulated candles, all four overlays and a 5m timeframe selection. Light mode persisted on reload. The verified candidate returned fixture source, no Spot or Futures control and no daily ledger data. HTTP 409 rejected direct preview Start. The retired status route returned 404. The Production database directory remained empty.

| Check | Actual result |
| --- | --- |
| Development dashboard preparation from `apps/market-engine` using `node --import tsx src/api/prepare-paper03-dashboard.ts` | Final `tmp/arbix-paper-03-dashboard/build-6KdQsO` passed checkout and artifact verification. An earlier successful browser-review build revealed contrast and refresh presentation changes. One final compilation published the corrected bundle. Restricted tsx initialization had returned a Windows user lookup ENOMEM. Normal Windows permissions let the approved build run. |
| Browser · `node tmp/task4-browser-check.mjs` | Passed on the final release. Local screenshots are `tmp/task4-home.png`, `tmp/task4-home-light.png` and `tmp/task4-position.png`. |
| Engine · `node ./node_modules/vitest/vitest.mjs run src/sessions/binance-execution.test.ts src/sessions/binance-private-rest.test.ts src/market/binance-catalogue.test.ts src/api/local-dashboard.test.ts src/spot/spot-paper-runtime.test.ts src/futures/futures-paper-runtime.test.ts --maxWorkers=1 --no-file-parallelism` | Initial 48 passed with two outdated fixture expectations. The final affected rerun of `src/api/local-dashboard.test.ts` and `src/sessions/binance-execution.test.ts` passed all 12. Across the six files, 50 distinct cases passed. Covers bounded authenticated request fixtures, signed-byte accuracy, permissions scope, Spot/Futures reconciliation, protection repair, invalid catalogue replacement and durable paper protections. |
| Dashboard · `node ./node_modules/vitest/vitest.mjs run src/pages/TradingTerminal.test.tsx src/pages/BinanceMarkets.test.tsx --maxWorkers=1 --no-file-parallelism` | Final 22 passed. The amount assertion was updated for the visible unit label. |
| Engine and dashboard · `node ./node_modules/typescript/bin/tsc --noEmit` from each package. Shared types · `node ../../apps/market-engine/node_modules/typescript/bin/tsc --noEmit` | All passed sequentially. |
| Production stage · `node --import tsx src/api/stage-production.ts 0.1.0-rc.1` from the engine package | Passed after preserving compatible nested dependency versions instead of flattening conflicting `fast-uri` versions. `Start-Arbix.ps1 -Verify` verified 1,415 files and native SQLite from the separate release directory. The packaged `--backup` operation refused while preview held the session lock. The manifest SHA-256 is `99DAAB74FA70247B97A0A3C7DE15BE737F1541EED39A5BD91DB1FBE75AAEA103`. |

No real exchange data, credentials, private sessions, trade or production deployment were used. No populated-ledger backup/restore or rollback drill was performed. The bundle and source do not authorize live execution. Public market runtime, externally provisioned signing credentials, private user-data reconnection and actual protection behavior remain unverified. [Operator procedure](TRADING_SESSION_RUNBOOK.md#bounded-supervised-paper-validation) · [Production runbook](PRODUCTION_RELEASE_RUNBOOK.md)

## Consolidated Task 3 trading sessions and execution

**Offline evidence on base `30d0c88`.** Run these commands from the indicated package directory. The worker limit is one and test files run serially.

| Check | Result |
| --- | --- |
| Engine · `node ./node_modules/vitest/vitest.mjs run src/sessions/paper-session.test.ts src/sessions/binance-execution.test.ts src/spot/spot-paper-runtime.test.ts src/futures/futures-paper-runtime.test.ts src/research/research.test.ts --maxWorkers=1 --no-file-parallelism` | 46 passed and one failed initially because the default-off diagnostic lost its specific message. The message was restored. |
| Engine · `node ./node_modules/vitest/vitest.mjs run src/futures/futures-paper-runtime.test.ts --maxWorkers=1 --no-file-parallelism` | 12 passed on the affected runtime, including the reviewed session entry and guarded drain. |
| Engine · `node ./node_modules/vitest/vitest.mjs run src/research/research.test.ts src/market/binance-catalogue.test.ts --maxWorkers=1 --no-file-parallelism` | 14 passed after integrating the catalogue eligibility check. Across the focused files, 52 distinct engine tests passed. |
| Dashboard · `node ./node_modules/vitest/vitest.mjs run src/pages/TradingTerminal.test.tsx --maxWorkers=1 --no-file-parallelism` | 12 passed, including canonical session Start and limits, emergency controls and fixture display. |
| Shared types · `node ../../apps/market-engine/node_modules/typescript/bin/tsc --noEmit` · Engine and dashboard · `node ./node_modules/typescript/bin/tsc --noEmit` in each | Passed sequentially after aligning the dashboard type import with its workspace convention. |

Fixtures exercise explicit preflight, shared trade-count and duration limits, drain and latch transitions, fee-aware Spot settlement, isolated Futures leverage and reduction, loopback control rejection, native OCO net quantity, reduce-only SL/TP acceptance, rejected protection, unknown outcomes, and SQLite reopen. They use Fastify injection and mocked market and signed-request contracts. No dashboard build, application or exchange feed, private endpoint, credential or real order was used. Supervised paper operation, sustained Windows resource use, actual Binance order and protection behavior, and private reconciliation remain unverified. [Operator procedure](TRADING_SESSION_RUNBOOK.md)

## Consolidated Task 2 strategy intelligence news and replay

**Offline PASS on the worktree based on `f88fb6f`.** Commands below ran from the stated package directories with one worker and file parallelism disabled. Counts report distinct cases.

| Directory and command | Result |
| --- | --- |
| `apps/market-engine` · `node ./node_modules/vitest/vitest.mjs run src/research/research.test.ts src/spot/spot-paper-runtime.test.ts src/futures/futures-paper-runtime.test.ts src/api/local-dashboard.test.ts --maxWorkers=1 --no-file-parallelism` | 43 passed before the final replay fixture was added. Includes both runtime integrations, isolated SQLite settlement and replay-dedup reopen, and shared-source prebuild validation. |
| `apps/market-engine` · `node ./node_modules/vitest/vitest.mjs run src/research/research.test.ts --maxWorkers=1 --no-file-parallelism` | Final research rerun passed all 9 cases and adds an explicit no-fill check when Futures depth predates required mark evidence. Across both runs, 44 distinct engine cases passed. |
| `apps/dashboard` · `node ./node_modules/vitest/vitest.mjs run src/pages/BinanceMarkets.test.tsx src/pages/TradingTerminal.test.tsx --maxWorkers=1 --no-file-parallelism` | Markets passed. An existing terminal control fixture initially expected every request to use one of two routes. It was updated to serve the new read-only News GET and assert the exact set of control POSTs. |
| `apps/dashboard` · `node ./node_modules/vitest/vitest.mjs run src/pages/TradingTerminal.test.tsx --maxWorkers=1 --no-file-parallelism` | Final terminal rerun passed all 11 cases. Across the Markets and Terminal files, 21 distinct dashboard cases passed. Fixture coverage includes causal report rendering, demo provenance, attributed news without invented sentiment, and control isolation. |
| `packages/shared-types` · `node ../../apps/market-engine/node_modules/typescript/bin/tsc --noEmit` | Passed. |
| `apps/market-engine` and `apps/dashboard` · `node ./node_modules/typescript/bin/tsc --noEmit` in each | Both passed sequentially. |

The deterministic evidence covers six rule families, direction-specific ranking, rejection on stale or mismatched data, bounded catalogue traversal and priority, chronological split and walk-forward windows, adverse costs, omitted funding and missing-mark handling, optional news transport and receipt timing, one cancellable replay, and preview API rejection. The runtime tests exercise the research hooks using fixtures, including consumed Spot signals after reopen and stale Futures plan rejection. The application, dashboard bundle, public-feed sessions, remote news fetches, and exchange or private API requests were outside verification. Official publisher documentation was consulted for configuration. No independently verified replay dataset or reference repository was supplied. Runtime fit under broad-market use, real fills and funding calibration, and supervised paper acceptance remain open. [Operator workflow](RESEARCH_WORKSPACE.md)

## Consolidated Task 1 Binance Futures paper and portfolio risk

**Implemented and offline-verified** on the uncommitted worktree based on clean `10ae833`. The tests used isolated temporary SQLite ledgers, mocked public responses and in-process API injection. They opened no live feeds, API listeners or exchange sessions.

| Check | Result |
| --- | --- |
| Futures lifecycle | **10 focused tests passed serially.** Covered explicit Start and automation off, missing evidence and exposure denial, a fee-inclusive partial LONG entry, successive reduce-only fills, duplicate book rejection, SHORT funding and durable reopen, MEDIUM and scoped HIGH admission, take-profit and drawdown exits, isolated liquidation, portfolio scope binding and an in-process control test. Public market-data parsing used mocked responses. |
| Existing engine paths | **35 directly affected or reused cases passed serially** across the leverage policy, Spot runtime, server configuration and terminal fixture suites. |
| Dashboard | **10 focused tests passed serially.** Verified paper equity and signed P&L, opportunity provenance, combined risk, Futures control routing, position/chart behavior, canonical navigation and demo separation. |
| Typechecks | Shared types, market engine and dashboard passed sequentially. |
| Operations | No new listener, dashboard build, private API request or real order ran. Supervised Binance market observation, fee and bracket parity, strategy acceptance and operator visual review are pending. |

The first higher-leverage fixture used a 10 bps spread and correctly failed HIGH's 8 bps spread gate. The successful HIGH scenario now uses a 5 bps fixture. Fixture account typing was narrowed after the typechecker identified two paper profiles may have different products enabled.

```powershell
Push-Location apps/market-engine
node ./node_modules/vitest/vitest.mjs run src/futures/futures-paper-runtime.test.ts src/risk/futures-risk-and-leverage-manager.test.ts src/spot/spot-paper-runtime.test.ts src/api/server-config.test.ts src/api/terminal-fixture.test.ts --maxWorkers=1 --no-file-parallelism
node ./node_modules/vitest/vitest.mjs run src/futures/futures-paper-runtime.test.ts --maxWorkers=1 --no-file-parallelism
node ./node_modules/typescript/bin/tsc --noEmit
Pop-Location
Push-Location apps/dashboard
node ./node_modules/vitest/vitest.mjs run src/pages/TradingTerminal.test.tsx --maxWorkers=1 --no-file-parallelism
node ./node_modules/typescript/bin/tsc --noEmit
Pop-Location
Push-Location packages/shared-types
node ../../apps/market-engine/node_modules/typescript/bin/tsc --noEmit
Pop-Location
```

The working limits use a reviewed single maintenance bracket, conservative fully correlated exposure and sampled IOC fills. Liquidation is a paper approximation. Missing funding receipts or legal depth leave exposure unresolved. Real exchange protection and disconnect recovery are outside this acceptance. [Operator guide](FUTURES_PAPER_RUNBOOK.md) · [Architecture](architecture.md#consolidated-task-1-futures-paper-and-portfolio-risk)

## Phase 6C complete SMC foundation

**Implemented and offline-verified** on the uncommitted worktree based on clean `f17eb95`.

| Check | Result |
| --- | --- |
| Market engine | **36 focused serial tests passed.** Verified bullish and bearish three-candle gaps in all eight intervals, third-close confirmation and strict boundaries, opposing-candle selection for BOS and CHOCH order blocks, equal-swing pool deduplication, confirmed sweep mitigation, dealing range bands, expiry and invalidation precedence, stable evidence across prefixes and rollover, stale and discontinuous input rejection, same-product cached context and dashboard artifact fingerprinting. |
| Dashboard | **19 focused serial tests passed.** Verified zone source and evidence, confirmation timestamps, zone settings on the existing detail path, local chart toggles without fetching, independently rendered higher-timeframe context, and existing market and terminal charts. |
| Typechecks | Shared types, market engine and dashboard passed sequentially. |
| Operations | The canonical port 5173 was free at the final check. No launcher, dashboard build, exchange request, paper trade or preview port was used. |

```powershell
Push-Location apps/market-engine
node ./node_modules/vitest/vitest.mjs run src/market/smc-zones.test.ts src/market/market-structure.test.ts src/market/binance-market-intelligence.test.ts src/api/local-dashboard.test.ts --maxWorkers=1 --no-file-parallelism
Pop-Location
Push-Location apps/dashboard
node ./node_modules/vitest/vitest.mjs run src/pages/BinanceMarkets.test.tsx src/pages/TradingTerminal.test.tsx --maxWorkers=1 --no-file-parallelism
Pop-Location
Push-Location packages/shared-types
node ../../apps/market-engine/node_modules/typescript/bin/tsc --noEmit
Pop-Location
Push-Location apps/market-engine
node ./node_modules/typescript/bin/tsc --noEmit
Pop-Location
Push-Location apps/dashboard
node ./node_modules/typescript/bin/tsc --noEmit
Pop-Location
```

Operator visual review, parameter calibration on real-market data and strategy acceptance remain pending. Zones are reconstructed from the bounded candle window. The current dealing range can change when a newer swing confirms, and higher-timeframe evidence is unavailable when its same-product cache is missing or stale. [Detection and lifecycle rules](architecture.md#phase-6c-complete-smc-foundation) · [Preview procedure](CENTRAL_APPLICATION_RUNBOOK.md#prepare-and-launch)

## Phase 6B SMC liquidity sweep detection

**Implemented and offline-verified** on the uncommitted worktree based on clean `dc4103c`.

| Check | Result |
| --- | --- |
| Market engine | **22 focused serial tests passed.** Covered upper and lower sweeps in all eight timeframes, strict wick and close boundaries, inclusive minimum penetration and volume thresholds, rejected and provisional candidates, unconfirmed swing and forming candle exclusion, missing or stale data, Spot/Futures isolation, and stable evidence as candles are appended and the window rolls. Verified settings validation and separate candidate and confirmation arrays on the existing market detail route. |
| Dashboard | **18 focused serial tests passed.** Covered confirmed chart markers, settings in the existing detail request, event and confirmation timestamps, level, penetration, volume evidence, provenance, rejected and provisional statuses, and removal of expired evidence. |
| Typechecks | Shared types, market engine and dashboard passed sequentially. |
| Existing preview | PID 9392 listened on port 5173 at the first check. No listener was present at the final check after work resumed. This task issued no launcher, Stop or process termination command. Updated bundle and browser review remain pending. |

```powershell
Push-Location apps/market-engine
node ./node_modules/vitest/vitest.mjs run src/market/market-structure.test.ts src/market/binance-market-intelligence.test.ts --maxWorkers=1 --no-file-parallelism
Pop-Location
Push-Location apps/dashboard
node ./node_modules/vitest/vitest.mjs run src/pages/BinanceMarkets.test.tsx src/pages/TradingTerminal.test.tsx --maxWorkers=1 --no-file-parallelism
Pop-Location
Push-Location packages/shared-types
node ../../apps/market-engine/node_modules/typescript/bin/tsc --noEmit
Pop-Location
Push-Location apps/market-engine
node ./node_modules/typescript/bin/tsc --noEmit
Pop-Location
Push-Location apps/dashboard
node ./node_modules/typescript/bin/tsc --noEmit
Pop-Location
```

No exchange requests, build, trade or strategy execution ran. The results establish deterministic classification, with real-market observations and threshold calibration still pending. [Detection rules](architecture.md#phase-6b-liquidity-sweeps) · [Preview procedure](CENTRAL_APPLICATION_RUNBOOK.md#prepare-and-launch)

## Phase 6A SMC market structure foundation

**Implemented and offline-verified** on the uncommitted worktree based on clean `3f6a387`.

| Check | Result |
| --- | --- |
| Market engine | **31 focused serial tests passed.** Covered swing timing in all eight intervals, equal extrema, wick-only and equal-close rejection, bullish and bearish BOS and CHOCH, pending confirmation and cancellation, single use of confirmed references, no look-ahead on successive prefixes, no reclassification after rollover, Spot/Futures isolation and rejection of missing, malformed and stale data. Included existing indicator and artifact verification. |
| Dashboard | **17 focused serial tests passed.** Covered demo provenance, settings on the existing detail request, confirmed overlays and timestamps, provisional breakdown, stale evidence removal and the existing terminal chart. |
| Typechecks | Shared types, market engine and dashboard passed sequentially. |
| Preview and market evidence | Port 5173 remained on PID 9392. No preview launch, dashboard build, exchange request or execution ran. Visual inspection of the updated preview and real-market observations remain pending. |

```powershell
Push-Location apps/market-engine
node ./node_modules/vitest/vitest.mjs run src/market/market-structure.test.ts src/market/binance-market-intelligence.test.ts src/market/technical-indicators.test.ts src/api/local-dashboard.test.ts --maxWorkers=1 --no-file-parallelism
Pop-Location
Push-Location apps/dashboard
node ./node_modules/vitest/vitest.mjs run src/pages/BinanceMarkets.test.tsx src/pages/TradingTerminal.test.tsx --maxWorkers=1 --no-file-parallelism
Pop-Location
Push-Location packages/shared-types
node ../../apps/market-engine/node_modules/typescript/bin/tsc --noEmit
Pop-Location
Push-Location apps/market-engine
node ./node_modules/typescript/bin/tsc --noEmit
Pop-Location
Push-Location apps/dashboard
node ./node_modules/typescript/bin/tsc --noEmit
Pop-Location
```

The acceptance scope is causal classification on bounded fixture and mocked inputs. The first 44 bars with default settings supply context for published break labels. A confirmed event can age out with the input window or be hidden when freshness expires. [Rules and timing](architecture.md#phase-6a-smc-market-structure) · [Preview procedure](CENTRAL_APPLICATION_RUNBOOK.md#prepare-and-launch)

## Phase 5 market regime detection

**Implemented and offline-verified.** The uncommitted working tree was tested on clean base `af2b495` with deterministic candles, mocked REST responses and in-process API injection.

| Check | Result |
| --- | --- |
| Engine | **27 focused serial tests passed.** Covered all six regimes, exact inclusive thresholds, volume confirmation, missing and stale data, forming-candle exclusion across all eight timeframes, price and EMA evidence, deterministic results, timeframe conflict, and Spot/Futures isolation. Verified cached context adds no retrieval and the existing router rejects invalid thresholds and timeframe requests. Included dashboard artifact fingerprint coverage. |
| Dashboard | **15 focused serial tests passed.** Covered the selected regime and row summary, explicit context and threshold inputs, conflict, local expiry without fetching, and existing Markets and terminal chart behavior. |
| Typechecks | Shared types, market engine and dashboard passed sequentially. |
| Existing preview | Port 5173 remained on PID 9392. Browser visual review and real-market regime observations remain pending. |

```powershell
Push-Location apps/market-engine
node ./node_modules/vitest/vitest.mjs run src/market/market-regime.test.ts src/market/technical-indicators.test.ts src/market/binance-market-intelligence.test.ts src/api/local-dashboard.test.ts --maxWorkers=1 --no-file-parallelism
Pop-Location
Push-Location apps/dashboard
node ./node_modules/vitest/vitest.mjs run src/pages/BinanceMarkets.test.tsx src/pages/TradingTerminal.test.tsx --maxWorkers=1 --no-file-parallelism
Pop-Location
Push-Location packages/shared-types
node ../../apps/market-engine/node_modules/typescript/bin/tsc --noEmit
Pop-Location
Push-Location apps/market-engine
node ./node_modules/typescript/bin/tsc --noEmit
Pop-Location
Push-Location apps/dashboard
node ./node_modules/typescript/bin/tsc --noEmit
Pop-Location
```

No market connection, strategy execution, live order, browser launch or build ran. The tests check reproducibility and data handling. The thresholds have no public-market calibration or profitability acceptance evidence. [Thresholds and context](architecture.md#phase-5-market-regime-detection) · [Preview procedure](CENTRAL_APPLICATION_RUNBOOK.md#prepare-and-launch)

## Phase 4 technical indicator foundation

Verified on the uncommitted working tree based on clean `a2cb47f`. Tests used deterministic OHLCV fixtures and mocked chart responses. No exchange requests, feeds, strategy execution, build or listener start ran.

| Check | Result |
| --- | --- |
| Indicator and engine integration | **39 tests passed serially** across the targeted indicator, market intelligence, terminal fixture, central dashboard artifact and Spot paper cases. Verified SMA, EMA, ATR, RSI, volume baseline and relative volume, all eight timeframes, responses crossing a close, unfinalized cache rollover, gaps, malformed input, stale and insufficient history, Spot/Futures separation, and period validation. |
| Dashboard | **13 tests passed serially** across Markets and the Trading Terminal. Verified selected chart indicators, configurable SMA/EMA periods, demo/cached/live labels, stale display expiration and existing chart behavior. |
| Typechecks | Shared types, market engine and dashboard passed sequentially. The first engine typecheck caught a read-only mapped period type. The period input now uses a mutable validated copy. |
| Existing preview | Port 5173 remained on PID 9392. Updated bundle preparation and operator visual review remain pending. |

The initial focused run exposed an incorrect expected EMA value for the two-period fixture. The expectation was corrected against independent seed-and-update arithmetic. Engine and dashboard checks then passed.

```powershell
Push-Location apps/market-engine
node ./node_modules/vitest/vitest.mjs run src/market/technical-indicators.test.ts src/market/binance-market-intelligence.test.ts src/api/terminal-fixture.test.ts src/api/local-dashboard.test.ts src/spot/spot-paper-runtime.test.ts --maxWorkers=1 --no-file-parallelism
node ./node_modules/typescript/bin/tsc --noEmit
Pop-Location
Push-Location apps/dashboard
node ./node_modules/vitest/vitest.mjs run src/pages/BinanceMarkets.test.tsx src/pages/TradingTerminal.test.tsx --maxWorkers=1 --no-file-parallelism
node ./node_modules/typescript/bin/tsc --noEmit
Pop-Location
Push-Location packages/shared-types
node ../../apps/market-engine/node_modules/typescript/bin/tsc --noEmit
Pop-Location
```

For review, close the current preview when convenient, verify or prepare the matching dashboard, then launch `.\scripts\Start-Arbix.ps1 -Preview` from the checkout root and open Markets. [Operator commands](CENTRAL_APPLICATION_RUNBOOK.md#prepare-and-launch)

## Phase 3 Binance Market Intelligence

Verified on the uncommitted working tree based on clean `74c243a`. Market fixtures and mocked Binance REST responses supplied all test data. Official API documentation was consulted. No Binance data request, extra listener, financial paper execution or dashboard build ran.

| Check | Result |
| --- | --- |
| Market feature and engine integration | **34 tests passed serially** across Market Intelligence, catalogue, central dashboard and Spot paper. Verified all eight intervals, UTC week and calendar month alignment, gaps and stale candles, closed-only trend and volatility, midpoint spread, bounded depth, imbalance and slippage, product-qualified data, public call coalescing, capacity rejection, existing Spot book reuse, and the central fixture route. |
| Markets and terminal dashboard | **12 tests passed serially.** Verified ticker provenance, independent Spot and Futures selections, the selected OHLCV chart, timeframe changes, depth and volatility display, and existing dashboard routes and controls. |
| Types and workspace | Both package typechecks passed. Port 5173 remained bound to the pre-existing listener PID 9392. |
| Pending real-market checks | Public endpoint reachability, saved-catalogue coverage, CPU, memory, bandwidth and browser visual acceptance on the operator's Windows session remain unverified. |

```powershell
Push-Location apps/market-engine
node ./node_modules/vitest/vitest.mjs run src/market/binance-market-intelligence.test.ts src/market/binance-catalogue.test.ts src/api/local-dashboard.test.ts src/spot/spot-paper-runtime.test.ts --maxWorkers=1 --no-file-parallelism
node ./node_modules/typescript/bin/tsc --noEmit
Pop-Location
Push-Location apps/dashboard
node ./node_modules/vitest/vitest.mjs run src/pages/BinanceMarkets.test.tsx src/pages/TradingTerminal.test.tsx --maxWorkers=1 --no-file-parallelism
node ./node_modules/typescript/bin/tsc --noEmit
Pop-Location
```

For operator review on the canonical app, close the existing preview in its original terminal, verify or prepare the updated dashboard once, then launch the fixture profile and open Markets. [Launcher and build commands](CENTRAL_APPLICATION_RUNBOOK.md#prepare-and-launch)

## Central application consolidation

Verified on the worktree based on clean `60fa1d4`. The canonical app factory was exercised with an isolated prebuild fixture. No application was bound to an operator port and no real bundle was built during this check.

| Check | Result |
| --- | --- |
| Canonical application | **8 tests passed serially** in the dashboard artifact and integration test file. Exercised all 11 direct page URLs and the bundled asset path, same-origin Health, Home/Positions and Markets API data, rejection of all five demo lifecycle controls, and absence of the retired page routes. The prebuilt receipt refuses stale or missing inputs, including the shared catalogue contract. |
| Existing Spot read-only protection | **1 focused case passed.** Ledger-backed preview Start returned 409, cross-origin Start returned 403, discovery stayed idle and no fill was written. Existing Spot and legacy ledgers remained incompatible, and the USD 50 hard cap held. |
| Checkout and writer ownership | **PASS with isolated fixtures.** A second checkout session and a second Spot database writer both failed while the owner was active, then acquired their respective guards after close. |
| Dashboard and types | **11 dashboard tests passed serially**, including shared navigation, canonical Positions, catalogue search and filtered results. Both package typechecks and the PowerShell launcher syntax check passed. |
| Operator listeners | **Existing sessions retained.** PID 10160 on 5173 reported STOPPED, zero active and unresolved executions and disabled automation. The existing default ledger writer marker named PID 10160. PID 16996 on 5174 was a read-only Vite preview. Both processes were owned by HP. No 5175 or 3001 loopback listener was observed. |
| Bundle and cutover | **Pending operator cutover.** Read-only receipt verification reported `Dashboard build inputs changed`. Close the original sessions normally and prepare one current dashboard bundle before launch. [Cutover runbook](CENTRAL_APPLICATION_RUNBOOK.md) |

```powershell
Push-Location apps/market-engine
node ./node_modules/vitest/vitest.mjs run src/api/local-dashboard.test.ts --maxWorkers=1 --no-file-parallelism
node ./node_modules/vitest/vitest.mjs run src/spot/spot-paper-runtime.test.ts -t 'rejects preview and cross-origin Start' --maxWorkers=1 --no-file-parallelism
node ./node_modules/typescript/bin/tsc --noEmit
Pop-Location
Push-Location apps/dashboard
node ./node_modules/vitest/vitest.mjs run src/pages/TradingTerminal.test.tsx src/pages/BinanceMarkets.test.tsx --maxWorkers=1 --no-file-parallelism
node ./node_modules/typescript/bin/tsc --noEmit
Pop-Location
```

## Offline Binance instrument eligibility catalogue

Verified on the uncommitted worktree based on clean `692a04a`. Reviewed the official Spot filter and USDⓈ-M exchange-information schemas without querying exchange data endpoints. [Spot filters](https://developers.binance.com/en/docs/products/spot/filters) · [USDⓈ-M market data](https://developers.binance.com/en/docs/catalog/core-trading-derivatives-trading-usd-s-m-futures/api/rest-api/market-data#exchange-information)

| Check | Result |
| --- | --- |
| Engine | **16 tests passed serially** including five catalogue tests and the affected discovery tests. Verified distinct product rules for the same symbol, market-notional flags, grid fields, missing and malformed evidence, stale cached rules and samples, liquidity and resource rejection, 153 generated symbols, one read-only route, and cache loading. An initial test revealed that Windows requires explicit empty-directory cleanup. The test now uses that cleanup. |
| Dashboard | **11 tests passed serially** in the Markets and Trading Terminal files. Verified fixture, cached and unavailable provenance, product and eligibility filters, search, pagination, rejection reasons and the surrounding navigation. |
| Typechecks | **Passed** for the engine and dashboard. |
| Isolated fixture preview | **PASS.** `GET /markets` returned 200. `q=SOL` returned distinct Spot and USDⓈ-M results. The preview reported STOPPED, disabled automation and zero adapters. The mutation probe returned 405. The fixture-only listener on 5175 closed afterward. Existing listeners on 5173 and 5174 kept their original PIDs. |

```powershell
Push-Location apps/market-engine
node ./node_modules/vitest/vitest.mjs run src/market/binance-catalogue.test.ts src/market/market-discovery.test.ts --maxWorkers=1 --no-file-parallelism
node ./node_modules/typescript/bin/tsc --noEmit
Pop-Location
Push-Location apps/dashboard
node ./node_modules/vitest/vitest.mjs run src/pages/BinanceMarkets.test.tsx src/pages/TradingTerminal.test.tsx --maxWorkers=1 --no-file-parallelism
node ./node_modules/typescript/bin/tsc --noEmit
node ./node_modules/vite/bin/vite.js --config vite.catalogue-preview.config.ts
# Close the fixture preview with Ctrl+C before leaving the directory.
Pop-Location
```

Implementation files include shared `binance-catalogue.ts` and its barrel export, the market catalogue, fixture and snapshot loader, the reused discovery helpers, the terminal API and startup wiring, the dashboard API decoder, `BinanceMarkets.tsx` and its terminal and stylesheet integration, the dedicated Vite config and dashboard tsconfig, and the focused tests. The catalogue has no financial mutation caller. Public snapshot acquisition, actual eligible-universe coverage, account fees, supervised paper acceptance and Production deployment remain unverified. No exchange feeds, automation, trades, existing-ledger access or production build ran.

## Binance terminal UI consolidation

The current check used the uncommitted worktree based on clean `1413e7f`. UI tests use deterministic data. The loopback design preview serves DEMO DATA through Vite. Statement scope and evidence levels follow the [project master](PROJECT_MASTER.md#evidence-boundaries).

| Check | Result |
| --- | --- |
| Terminal dashboard | **9 focused serial cases passed.** Covered persisted and demo activity, common position summary fields, direct navigation to rows 1,231–1,250 with a 12-row rendered window, chart intervals and overlays, current and stale Futures marks, one shared read cadence, the preserved Spot emergency action and the unified sidebar. |
| Dashboard typecheck | **Passed.** |
| Loopback fixture preview | **PASS.** Home, Positions and the updated terminal module returned HTTP 200. The preview returned 100 demo positions, a 24-candle monthly fixture chart and no persisted daily or open-position statistics. Runtime status was STOPPED with automation disabled and zero adapters. The mutation probe returned HTTP 405. |
| Real-market and Production | **Pending.** This check ran no engine tests, build, exchange requests, feeds, automation, trades, SQLite writes or deployment. Operator visual review remains pending. |

```powershell
Push-Location apps/dashboard
node ./node_modules/vitest/vitest.mjs run src/pages/TradingTerminal.test.tsx --maxWorkers=1 --no-file-parallelism
node ./node_modules/typescript/bin/tsc --noEmit
Pop-Location
```

Archived PAPER-03 and OPS-02 verdicts remain in these records. They are superseded as product acceptance gates. Binance-only acceptance requires separate coverage of eligible-instrument discovery and read-only market data, supervised Spot paper execution and recovery, walk-forward and live paper strategy evidence, Futures margin, funding, stops and liquidation safety, and versioned Production restore and rollback. Previously observed public data from the arbitrage engine only supports its historical scope. [Roadmap](DEVELOPMENT_ROADMAP.md#binance-product-roadmap)

## Archived OPS-02 development startup verification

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
| Extended public-market acceptance | The first attempt failed the feed stability gate. The repeat stopped at initial Binance synchronization. The current operator runbook requires three passing preflights and complete evidence for each extended stage. OPS-02 remains TESTED. [Operator preparation](#ops-02-operator-run-preparation) |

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

## OPS-02 30-minute BTC repeat

**FAIL during startup.** The approved repeat ran on clean `f950b02` on 2026-12-18. It recorded **0 s of measured soak time**, **64.522 s overall**, and exit code 1. The runbook starts the measured window after all three books are fresh. The 99% freshness fraction, four drills, browser consistency and full-duration resource assessment therefore remain unmeasured in this repeat.

- **Isolation and preflight.** The previous receipt and process checks confirmed release of its writer and ports. No competing API or live application writer was present at launch. The existing application marker referenced an absent PID. The new run used a temporary SQLite store, loopback port 31867, public endpoints and the fixed $30 paper ceiling. A separate 20.009 s preflight passed **19/19** regular polls after initial synchronization took **45.337 s** and one Binance handshake attempt timed out.
- **Startup failure.** Bybit and OKX synchronized at 17:56:02 UTC. Binance `stream.binance.com:9443` reset with `ECONNRESET` at 17:56:38.512 UTC, retried two seconds later, and delivered no synchronized book by the 60-second deadline. Windows NetworkProfile logged no matching events during that startup window. The observed blocker is intermittent Binance public WebSocket connectivity from this machine. The underlying network or venue cause remains unconfirmed.
- **Bounded follow-up.** Two direct public BTC/USDT probes per port received depth on **one of two** attempts on 9443 and **zero of two** on 443. The successful depth update arrived in **1.181 s**. The Binance public REST depth snapshot returned HTTP 200 in **840 ms**. The comparison provides no evidence for switching the configured port. [Binance public spot stream documentation](https://github.com/binance/binance-spot-api-docs/blob/master/web-socket-streams.md#general-wss-information)
- **Safety and shutdown.** Startup and teardown accounting checks confirmed the fixed cap, empty ledger and wallet, zero exposure, and a stopped marker. No financial writes, duplicate effects, crashes or unhandled errors were observed. Teardown reached zero sockets and listeners and returned to the network/timer resource baseline. The filesystem observer saw WAL, SHM, and the soak writer lock disappear before scratch removal. The writer PID exited and all five recorded application files matched their preflight SHA-256 hashes.
- **Observed resources and API.** Five startup CPU intervals averaged **5.93% of one core** and peaked at **7.25%**. Peak sampled process working set was **200,232,960 bytes**. Teardown heap and RSS were **18,693,992** and **130,568,192 bytes**. The API checks ran during startup and teardown with `executionReady: false`. The browser observer waited for three-venue freshness, so dashboard transitions and the growth acceptance windows were unavailable.

The run used `pnpm --filter @arbix/market-engine exec node --unhandled-rejections=strict --expose-gc --import tsx src/ops/public-feed-soak.ts --duration-s 1800 --symbols BTC --poll-ms 1000 --sample-ms 10000 --warmup-s 60 --scenarios 'stale,socket-drop,graceful,emergency' --port 31867 --view-s 20 --out <new evidence directory>/30m.jsonl`. The runner and thresholds were unchanged. The [machine-readable summary](../tmp/ops-02-30m-repeat-20261218-175354-914745/acceptance-summary.json), [runner JSONL](../tmp/ops-02-30m-repeat-20261218-175354-914745/30m.jsonl), [timestamped console events](../tmp/ops-02-30m-repeat-20261218-175354-914745/console-events.jsonl), [CPU and writer proof](../tmp/ops-02-30m-repeat-20261218-175354-914745/process-cpu-and-writer.jsonl), and [Binance connectivity probes](../tmp/ops-02-30m-repeat-20261218-175354-914745/binance-connectivity.json) remain in the ignored local evidence directory.

Restore repeatable BTC/USDT depth delivery on the configured Binance port 9443 and rerun the short three-venue connectivity preflight. Then use a fresh isolated output directory for one complete 30-minute run. Longer stages await separate approval.

## OPS-02 Binance connectivity diagnostic

On 2026-12-18 UTC, the diagnostic used Windows NT 10.0.26300.0 and Node 24.11.0 on `f950b02` with existing documentation edits. The live window ran from 18:03:49.338 to 18:07:29.344 UTC, about 3m 40s including both short preflights. Both preflights used the configured Binance stream, one BTC/USDT market per venue, API injection, and fresh temporary SQLite stores. The 30-minute, 2-hour and 24-hour stages remain pending.

- **Transport.** Windows resolved both hosts to IPv4 and translated IPv6 addresses. For two default-route waves, both `stream.binance.com` ports connected over TCP in 163–267 ms and stalled at TLS in the 5-second transport probes. The independent WebSocket clients on those two ports stayed before TLS completion and reached the 21-second probe deadline, with 0/2 depth successes per port. A separate address-family probe produced both successes and stalls across IPv4 and IPv6. The Wi-Fi interface supplied both default routes. WinHTTP was direct and there was no detected manual WinINET proxy, PAC URL or Node proxy opt-in. The enabled outbound block rules reported by Windows were sandbox rules. The component responsible for the TLS stall remains unidentified.
- **Subscription and sequence.** The existing adapter synchronized and advanced BTC/USDT in one of its two configured-port trials. The other trial admitted no book and still had a pending handshake at 25 seconds. Binance public REST depth returned HTTP 200 twice. The market-data-only `data-stream.binance.vision:443` delivered subscribed depth in both default-route waves and in both address-family probes. With the same adapter and a diagnostic socket factory targeting that hostname, the book synchronized in 1.062 seconds and advanced. Both documented ports and the market-data-only hostname are supported. [Binance stream documentation](https://github.com/binance/binance-spot-api-docs/blob/master/web-socket-streams.md#general-wss-information)
- **Fix and regression.** A stalled TLS handshake outlived the WebSocket library's 20-second timeout. Binance now enforces that deadline with a wall-clock timer, terminates the pending socket, and uses the existing close event and reconnect backoff. Open, close and stop clear the timer. The new regression failed before the fix and passed afterward, verifying expiry, the first 2-second backoff, subsequent synchronization and timer cleanup.

| Short preflight | Time to three fresh books | Measured | Fresh polls | Exit | Median post-GC heap and RSS changes |
| --- | --- | --- | --- | --- | --- |
| Before fix | 2.479 s | 20.013 s | 19/19 | 0 | +188,760 B heap, −3,141,632 B RSS |
| After fix | 47.532 s | 20.007 s | 19/19 | 0 | +161,920 B heap, +16,166,912 B RSS |

The post-fix run recorded two 20-second handshake deadlines followed by the 2-second and 4-second retries. The third Binance connection synchronized. Both preflights had zero measured outages, zero unhandled errors, zero financial writes, and zero sockets and listeners at teardown. The runner closed SQLite, returned tracked network and timer resources to baseline, and left both scratch roots empty. The probes and runner used public data and never opened the application database. The short runs exercised API checks through injection, without browser observation or the scheduled soak drills.

Commands run from `apps/market-engine` for the probes and preflight, and from the workspace root for verification.

```text
node --unhandled-rejections=strict --import tsx <evidence>/probe.mjs <workspace> <evidence>
node --unhandled-rejections=strict <evidence>/address-family.mjs <workspace>/apps/market-engine <evidence>
node --unhandled-rejections=strict --expose-gc --import tsx src/ops/public-feed-soak.ts --duration-s 20 --symbols BTC --poll-ms 1000 --sample-ms 1000 --warmup-s 2 --scenarios none --out <evidence>/preflight-fixed.jsonl
pnpm --filter @arbix/market-engine exec vitest run src/adapters/binance src/adapters/orderbook-adapter-shutdown.test.ts src/ops/public-feed-outage.test.ts
pnpm --filter @arbix/market-engine typecheck
git diff --check
```

23 focused tests across 4 files, engine typecheck and Git diff check passed. Full suites and the production build were outside this focused follow-up. The ignored local evidence contains [transport and adapter JSONL](../tmp/ops-02-binance-diagnostic-20261218-180325/diagnostic.jsonl), [address-family comparisons](../tmp/ops-02-binance-diagnostic-20261218-180325/address-family.jsonl), [Windows proxy and firewall](../tmp/ops-02-binance-diagnostic-20261218-180325/windows-network.json), [Windows routes](../tmp/ops-02-binance-diagnostic-20261218-180325/routes.json), [initial preflight](../tmp/ops-02-binance-diagnostic-20261218-180325/preflight.jsonl), [post-fix preflight](../tmp/ops-02-binance-diagnostic-20261218-180325/preflight-fixed.jsonl) and [post-fix console](../tmp/ops-02-binance-diagnostic-20261218-180325/preflight-fixed-console.txt).

Compare repeat preflight startup on the intended or another operator-approved network. If stalls recur, use the captured addresses and UTC timestamps to trace outbound TLS before seeking approval for a fresh 30-minute run. [Short preflight procedure](OPS_02_PUBLIC_SOAK.md#short-connectivity-preflight)

## OPS-02 repeatability and Windows background workflow

On 2026-12-18 UTC the three consecutive foreground preflights ran on clean `69cdbc2`, using new SQLite stores, BTC/USDT, one poll per second and 20-second measured windows. Each used the direct [short public command](#ops-02-regression-evidence) with the default Binance stream.

| Start UTC | Binance attempts | Handshake deadlines | Three fresh books | Measured | Fresh polls | Result |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| 18:12:20 | 1 | 0 | 2.279 s | 20.000 s | 19/19 | PASS |
| 18:12:50 | 2 | 1 | 23.718 s | 20.002 s | 19/19 | PASS |
| 18:13:38 | 3 | 2 | Exceeded 60 s | 0 s | 0 | FAIL |

Bybit and OKX synchronized on the third attempt. Binance reached two 20-second handshake deadlines and the third connection stayed pending until teardown. These are pre-open timeouts. The previous transport probe observed the TLS stall directly. All three preflights ended with zero sockets and listeners, empty isolated scratch directories and no unhandled errors. The repeatability gate failed and no 30-minute run launched. [Machine-readable summary](../tmp/ops-02-operator-20261218-181219/preflight-summary.json) [Third run JSONL](../tmp/ops-02-operator-20261218-181219/preflight-3/events.jsonl) [Third run adapter errors](../tmp/ops-02-operator-20261218-181219/preflight-3/stderr.txt)

| Check | Result |
| --- | --- |
| `pnpm --filter @arbix/market-engine exec vitest run --maxWorkers=2` | 530 passed in 33 files |
| `pnpm --filter @arbix/dashboard test --maxWorkers=2` | 67 passed in 10 files |
| `pnpm --filter @arbix/market-engine exec vitest run src/ops/public-feed-soak.test.ts` | 1 passed. Verified early cancellation and database closure in a real child with isolated scratch. |
| `pnpm typecheck` and `pnpm build` | Passed on the final worktree |
| `git diff --check` | Passed |

The full suites ran once on the `69cdbc2` worktree with the background workflow. The short validation then exposed two workflow issues. The tsx loader left cache files in the SQLite scratch directory, and teardown during early cancellation tried to scan before discovery existed. The worker disables the loader cache, and early teardown checks its own resources and safety state without calling market-dependent diagnostics. The focused regression, typecheck, and build ran after these changes. [Engine results](../tmp/ops-02-operator-20261218-181219/engine.log) [Dashboard results](../tmp/ops-02-operator-20261218-181219/dashboard.log) [Cancellation regression](../tmp/ops-02-operator-20261218-181219/cancel-regression.log)

The [Windows commands](OPS_02_PUBLIC_SOAK.md#unattended-windows-run) observed a live detached PID from another shell, rejected a competing launch, and retrieved final reports. The initial runner reached 19/19 fresh polls over 20.006 s, with the cache artifact causing its wrapper report to fail. After both fixes, the short worker completed automatically in 63.777 s with a valid failed report for the Binance startup deadline. A separate early stop produced a cancelled report after 1.619 s. Both final runs reported clean shutdown, zero sockets and listeners, and empty scratch roots. Both PIDs and the workspace launch guard were released. [Initial runner receipt](../tmp/ops-02-operator-20261218-181219/background-short-report.json) [Duplicate attempt](../tmp/ops-02-operator-20261218-181219/background-duplicate.log) [Automatic completion receipt](../tmp/ops-02-operator-20261218-181219/background-final-short-report.json) [Cancellation receipt](../tmp/ops-02-operator-20261218-181219/background-final-cancel-report.json)

## OPS-02 operator run preparation

Verified on Windows with Node 24.11.0 and pnpm 12.28.0 on the working tree based on `505ef96`. The background presets now target Binance's public market-data-only WebSocket, which the saved diagnostic showed synchronizing and advancing depth with this adapter. The dedicated Vite proxy routes browser reads to the current isolated worker. Operator-network repeatability, sustained real-market freshness, resource trends and dashboard observations remain pending. The completed financial audit and long public runs were outside this verification.

| Command or check | Result |
| --- | --- |
| `pnpm typecheck` | Passed across the workspace. |
| `pnpm --filter @arbix/market-engine exec vitest run src/ops/public-feed-soak.test.ts src/ops/public-feed-outage.test.ts --maxWorkers=2` | Three passed. The initial sandboxed run had one child startup failure from `uv_os_get_passwd`. All three passed with normal Windows process permissions. |
| `node tmp/ops02-offline-verify/verify.mjs` | Passed with fixture REST responses and intercepted WebSockets. Verified the arguments for all four presets, Binance port and depth path, Bybit and OKX destinations, clean cancellation with empty scratch, and a real Vite loopback proxy with its own cache. The first fixture assertion assumed one socket per venue and was corrected to compare the distinct venue hosts. |
| PowerShell parser on the operator runbook | All four command blocks parsed. |
| `git -c safe.directory=D:/Dream/arbix-ai-starter/arbix-ai diff --check` | Passed. |

Public acceptance restarts with three consecutive 20-second preflights on the operator's network. Review and approve the 30-minute, 2-hour and 24-hour stages in sequence. [Exact commands and thresholds](OPS_02_PUBLIC_SOAK.md)

## OPS-02 RSS failure and follow-up

On clean `7f26a97`, three 20-second BTC preflights on the market-data-only route passed at 20/20, 20/20 and 19/19 fresh polls. Startup recoveries were 2.171 s, 1.156 s and 1.148 s with clean teardown. The following BTC stage measured 1,800.002 s at 1,559/1,562 fresh regular polls (99.81%). All four drills passed and the longest unplanned outage was 1.120 s. It **failed** with exit 1 because median RSS rose 116.25 MiB against a 64 MiB allowance. Median post-GC heap rose 1.50 MiB against 32 MiB. The report records clean teardown, zero tracked sockets and listeners, no unexpected errors and empty scratch. The saved directory has no paired dashboard observations. [Preflight 1](../tmp/ops-02-background/2e7e9fef-7304-4fbc-a4b0-6a837a719423/report.json) [Preflight 2](../tmp/ops-02-background/c81b74de-952c-49fd-8381-cca7a936a4cf/report.json) [Preflight 3](../tmp/ops-02-background/7346f480-d47a-4b89-82cf-2a45f7fcc98e/report.json) [Failed report](../tmp/ops-02-background/23c1e27a-70a6-446b-b8a4-32150369045c/report.json)

All 158 samples were fresh. The phase ranges below use each sample exactly once. Times are relative to first freshness. Values are min / median / max in MiB.

| Phase | Samples | RSS | Post-GC heap |
| --- | ---: | --- | --- |
| Before stale drill (60–103 s sampled) | 5 | 108.40 / 125.84 / 292.20 | 19.23 / 19.33 / 19.51 |
| After stale drill | 37 | 199.07 / 212.53 / 251.44 | 19.64 / 19.91 / 20.19 |
| After socket drop | 39 | 192.88 / 239.27 / 244.11 | 19.97 / 20.20 / 20.33 |
| After graceful restart | 37 | 196.11 / 236.84 / 283.23 | 20.36 / 20.63 / 20.75 |
| After emergency reset and restart | 40 | 198.89 / 202.17 / 242.55 | 20.39 / 20.80 / 20.94 |

- **Warm-up and trend.** The old runner began recording at 60 s, near the first scheduled metadata refresh. Its first five RSS values were 292.20, 108.40, 125.84, 120.38 and 150.06 MiB. Their median sampled a low band before the stale/resume drill. RSS later fell and recovered in steps, with 35 consecutive samples at 198.89–204.13 MiB before a late shift to 241.18–242.55 MiB. The final window median was 242.09 MiB and teardown was 242.73 MiB. Even the late low band was above the original 189.84 MiB ceiling. This series is consistent with changing working-set residency and retained allocator capacity. It cannot establish a sustained leak or identify a native owner. [Raw sample series](../tmp/ops-02-background/23c1e27a-70a6-446b-b8a4-32150369045c/events.jsonl)
- **WebSocket and measurement evidence.** All 158 samples had three sockets, 16 WebSocket event listeners and two ref'ed Timeout resources. Twelve opens matched twelve closes. Four post-drill samples had 16 Immediates instead of eight, consistent with an extra round of injected API calls before the event loop serviced `light-my-request` callbacks. One sample had an extra TCP handle that cleared by the next sample. The three production adapters disable per-message compression. The stale drill paused and resumed transport reads, which can produce a catch-up burst. The saved run has no queue depths, V8 committed heap, Buffer/ArrayBuffer or external counters, and cannot attribute the RSS steps to a receive backlog, native TLS or allocator retention.
- **SQLite evidence.** Source inspection found one file-backed writer for the run. The running polls read engine diagnostics. The planned lifecycle controls write a small durable marker, and the runner verifies empty financial tables at the end. It closes SQLite before its teardown sample and removes scratch afterwards. The receipt shows empty scratch and teardown verified. File sizes describe WAL/sidecar behavior and writer release. Attribution to SQLite's native page cache would require allocator statistics.
- **Confirmed code changes.** Depth deltas validate both sides before mutating the book, avoiding full map copies. Sorted reads reuse parsed Decimal keys, and each scanner direction reuses the exact depth it priced for rules and returned snapshots. The pre-drill baseline requires five eligible samples. Regular resource samples wait for queued API completions before collection. New telemetry records raw warm-up and pre-resume samples, pre-GC RSS, V8 and external/ArrayBuffer counters, best-effort WebSocket receive queues, and isolated SQLite file, sidecar and writer state. The same first/last five fresh post-warm-up medians and limits govern the verdict.

Verification used Node 24.11.0 and pnpm 12.28.0 on Windows in the dirty worktree based on `7f26a97`. The failed JSONL and report matched their original SHA-256 hashes. The preflight receipts were preserved. Verification scope covered the saved evidence and local fixtures.

| Command | Result |
| --- | --- |
| `pnpm --filter @arbix/market-engine exec vitest run src/orderbook/order-book.test.ts src/arbitrage/arbitrage-scanner.test.ts src/adapters/binance/binance-sequence.test.ts src/adapters/orderbook-adapter-shutdown.test.ts src/ops/public-feed-resources.test.ts src/ops/public-feed-soak.test.ts src/ops/public-feed-outage.test.ts --maxWorkers=2` | 50 passed in seven files with normal Windows process permissions. Covers cross-side atomicity, exact price ordering and depth limits, scanner reuse, actual loopback WebSocket counters and isolated SQLite closure. |
| `pnpm --filter @arbix/market-engine typecheck` | Passed. |
| `node --expose-gc tmp/ops02-rss-follow-up/book-allocation.cjs before` and `node --expose-gc tmp/ops02-rss-follow-up/book-allocation.cjs after` | Same fixture checksum across 6,000 depth updates with periodic sorted reads. Sampled peak RSS was 202.69 MiB before and 103.23 MiB after. Post-GC heap was 23.28 MiB and 23.73 MiB, with identical external and ArrayBuffer values. This short isolated workload confirms reduced allocation pressure. Live RSS acceptance remains pending. |
| PowerShell parser on the operator runbook | All six command blocks parsed. |
| `git -c safe.directory=D:/Dream/arbix-ai-starter/arbix-ai diff --check` | Passed. |

Repeat the same 30-minute BTC workload with current telemetry and matched dashboard evidence before the longer stages. [Next validation commands](OPS_02_PUBLIC_SOAK.md#rss-follow-up)

## OPS-02 RSS repeat and V8 allocation profile

On clean `8893517`, run `c2876306-2244-4068-a291-6bd725d98faa` measured 1,800.005 s with 1,683/1,685 fresh polls (99.88%), all four drills, a 1.011 s maximum outage and clean teardown. It **failed** exit 1 at **73.68 MiB RSS growth versus 64 MiB**. The first and last five fresh sample medians were 115.28 and 188.96 MiB RSS. Physical V8 heap capacity grew from 39.24 to 156.74 MiB (+117.50 MiB), while live post-GC heap grew from 20.20 to 22.89 MiB (+2.69 MiB). Median external bytes grew 0.01 MiB and ArrayBuffers grew 0.02 MiB. The directory contains the failed receipt and no paired dashboard observations. [Failed report](../tmp/ops-02-background/c2876306-2244-4068-a291-6bd725d98faa/report.json) [Complete telemetry](../tmp/ops-02-background/c2876306-2244-4068-a291-6bd725d98faa/events.jsonl)

The phase table accounts for all 165 regular samples. All were sampled during fresh polls. Values are min / median / max in MiB. Six additional warm-up samples had 25.24–104.74 MiB physical heap and 112.16–191.03 MiB RSS.

| Phase | Samples | RSS | Physical V8 heap | Post-GC live heap |
| --- | ---: | --- | --- | --- |
| Before stale drill | 5 | 105.41 / 115.28 / 189.70 | 26.24 / 39.24 / 179.99 | 20.06 / 20.20 / 20.25 |
| After stale drill | 39 | 173.79 / 210.40 / 238.89 | 86.99 / 152.74 / 190.24 | 20.42 / 20.97 / 21.28 |
| After socket drop | 40 | 158.85 / 199.56 / 235.79 | 152.99 / 154.74 / 188.99 | 21.09 / 21.28 / 21.50 |
| After graceful restart | 39 | 179.86 / 197.02 / 234.25 | 90.24 / 156.74 / 188.99 | 22.32 / 22.66 / 22.86 |
| After emergency restart | 42 | 184.45 / 196.77 / 225.53 | 90.49 / 156.62 / 192.74 | 22.42 / 22.79 / 23.00 |

- **GC and capacity.** Median immediate RSS change across forced GC was 0.00 MiB. The 60.8 s refresh sample fell 65.93 MiB after GC, then capacity dropped to 26.24 MiB at 70.9 s. After the stale drill and subsequent refresh, capacity reached 190.24 MiB before settling near 153 MiB. Restarts briefly returned capacity near 90 MiB and the next refresh expanded it again. Teardown retained 156.49 MiB capacity with 21.79 MiB live heap. This supports adaptive heap capacity and working-set retention as the mechanism behind most of the observed growth. The saved run provides no live allocation stacks for a per-source byte attribution.
- **Metadata and native resources.** Every regular sample with external memory at or above 8 MiB coincided with newly refreshed or rediscovered metadata. The largest transient ArrayBuffer sample was 38.09 MiB. The paused stale sample had 52,815 bytes across TCP readable queues and 35.05 MiB ArrayBuffers, with a venue catalogue refresh during the pause. All regular samples reported zero queued WebSocket bytes. Twelve opens matched twelve closes. SQLite WAL rose from 222,512 to 243,112 bytes across lifecycle writes and released its sidecars and writer at teardown. These observations support temporary body buffering and parsing as contributors. Socket retention and SQLite file growth show no matching trend.
- **Confirmed allocation sources.** Binance discovery consumed the full catalogue and discarded inactive symbols and permission arrays. Request `symbolStatus=TRADING&showPermissionSets=false` and continue local status, eligibility, rule and identity validation. Successful identical rules re-use previously validated metadata. Book sorting called Decimal's comparison method, which copies one operand and its digit array per comparison. The sorter compares the normalized positive finite Decimal keys directly, and each eligible side is read at most once per scan. The scanner retains detached frozen snapshots. [Binance endpoint parameters](https://developers.binance.com/en/docs/catalog/core-trading-spot-trading/api/rest-api/general)
- **Harness overhead.** The repeat recorded eight queued Immediates in 162 samples and 16 in three after drills. Fixtures separated direct scans, eight JSON round trips, and eight injected Fastify responses. The injection profiles showed extra response allocations from `light-my-request`. Using its stream mode reduced copying but still expanded the young generation. Background runs now keep the same eight JSON requests and assertions in the measured process through the existing isolated loopback listener with a reusable HTTP agent. The agent closes before API and SQLite teardown. The 60-second warm-up, one poll per second, GC sampling schedule, first/last five windows and limits govern the new run. Direct runs without a listener still support API injection.

### Bounded verification

Windows, Node 24.11.0, pnpm 12.28.0. Before measurements used clean `8893517`. After measurements and focused tests used the worktree based on that commit. The failed JSONL and report retained their SHA-256 hashes.

| Fixture workload | Before / control | After |
| --- | --- | --- |
| 16 catalogue refreshes, 3,200 synthetic Binance rows and 540 active | 49,287,568 Binance JSON bytes, 25.37 MiB sampled peak ArrayBuffers, 84.09 MiB post-GC capacity | 5,509,008 bytes, 7.31 MiB ArrayBuffers, 51.84 MiB capacity. Identical normalized output signature. |
| 1,200 BTC scans, identical three venue books of 1,000/200/400 levels per side | 14,400 depth reads, 5.134 s, 483 minor GCs, 83.59 MiB post-GC capacity | 7,200 reads, 1.102 s, 85 minor GCs, 31.59 MiB capacity. Identical full scan output signature. Inspector estimated Decimal-constructor allocations fell from 3,741 to 65 MiB. |
| 1,200 bursts of eight actual API requests after scanner fixes | Injection retained 158.09 MiB capacity after GC, with 128 MiB young-space capacity | Same-process HTTP retained 54.09 MiB, with 32 MiB young-space capacity. The serialized scanner signature matched. |
| 300 bursts of eight API requests, separated by 10 ms | Injection retained 85.09 MiB capacity after GC and RSS rose 45.80 MiB | HTTP retained 53.84 MiB and RSS rose 10.36 MiB. The serialized scanner signature matched. |
| 12-second CLI run with locally simulated venue feeds | — | 46/46 fresh polls and verified socket, HTTP and SQLite teardown. [Fixture JSONL](../tmp/ops02-capacity-profile/offline-short-e3ad03b3-aa4e-4024-b68c-b3baee1033d6.jsonl) |

The benchmark measures isolated workloads with accelerated request cadence. The fixture sizes, elapsed times and sampled peaks describe the local runs. A full real-market repeat is still required for acceptance. [Fixture and profiler](../tmp/ops02-capacity-profile/profile.mjs)

```powershell
$env:TSX_DISABLE_CACHE = '1'
$profileScript = '../../tmp/ops02-capacity-profile/profile.mjs'
foreach ($mode in 'catalogue','scan','json','api','http') {
    pnpm --filter @arbix/market-engine exec node --expose-gc --import tsx $profileScript $mode
}
foreach ($mode in 'catalogue','scan','api') {
    pnpm --filter @arbix/market-engine exec node --expose-gc --import tsx $profileScript $mode --sample-allocations
}
foreach ($mode in 'api','stream','http') {
    pnpm --filter @arbix/market-engine exec node --expose-gc --import tsx $profileScript $mode --paced
}
```

For before measurements, copy the local profiler to the same relative path in a checkout of `8893517` and run the catalogue, scan, JSON and injection modes. The offline end-to-end run used `--import <file URL of feed-fixture.mjs>` after `--import tsx` with `src/ops/public-feed-soak.ts --duration-s 12 --warmup-s 1 --sample-ms 1000 --poll-ms 250 --scenarios none --port 0 --binance-market-data --out <new JSONL>`. [Feed fixture](../tmp/ops02-capacity-profile/feed-fixture.mjs)

| Focused verification command | Result |
| --- | --- |
| `pnpm --filter @arbix/market-engine exec vitest run src/market/market-discovery.test.ts src/market/trading-rules.test.ts src/runtime/market-engine-runtime.test.ts src/orderbook/order-book.test.ts src/arbitrage/arbitrage-scanner.test.ts src/adapters/binance/binance-sequence.test.ts src/adapters/orderbook-adapter-shutdown.test.ts src/ops/public-feed-api.test.ts src/ops/public-feed-resources.test.ts src/ops/public-feed-soak.test.ts src/ops/public-feed-outage.test.ts --maxWorkers=2` | 96 passed in 11 files. Covers compact discovery eligibility, rule withdrawal and restoration, precise order including equal numeric prices, scan-local reuse, API parity and failure status, and resource teardown. |
| `pnpm --filter @arbix/market-engine typecheck` | Passed. |
| `git -c safe.directory=D:/Dream/arbix-ai-starter/arbix-ai diff --check` | Passed. |

## OPS-02 btc30 runner pass and acceptance review

**Runner PASS. Operator acceptance PENDING.** On 2026-12-19 UTC, run `a6cc1584-3c03-435c-83e4-b2eabc1cc27f` used clean `fce4177`, Node 24.11.0 on Windows, and the version 3 loopback HTTP runner. The same checkout's preceding short check delivered 20/20 fresh polls in 20.002 s with clean teardown. The full run measured 1,800.005 s with exit 0 and `result.passed: true`. [Short check](../tmp/ops-02-background/a8d5d7b7-dd99-4ec3-acbe-7742a6353ab9/report.json) [BTC receipt](../tmp/ops-02-background/a6cc1584-3c03-435c-83e4-b2eabc1cc27f/report.json) [Raw telemetry](../tmp/ops-02-background/a6cc1584-3c03-435c-83e4-b2eabc1cc27f/events.jsonl)

| Criterion | Reviewed evidence |
| --- | --- |
| Feed and drills | 1,688/1,690 fresh regular polls (99.88%). Initial synchronization took 1.038 s. Stale, socket drop, graceful stop and emergency recovery took 0.052, 4.046, 2.013 and 2.025 s. Stale pause rejected six directions and the runner asserted zero candidates. At 00:30:50 and 00:35:06 UTC all three otherwise valid books crossed the two-second age limit, without a recorded socket close. Both recovered by the next poll, after 1.007 and 1.020 s. The cause of the brief simultaneous age excursions is undetermined. |
| Growth | Reviewed all 165 regular samples, of which 164 were fresh, and recomputed the first and last five fresh medians. RSS went from 105.54 to 150.21 MiB, **+44.68 MiB of 64 MiB** allowed. Post-GC live heap went from 19.84 to 22.45 MiB, **+2.61 MiB of 32 MiB**. Physical V8 heap capacity grew 52.50 MiB and external memory 0.15 MiB. RSS peaked at 200.61 MiB before the emergency drill, then dropped and leveled near 150 MiB in the last window. |
| Resources and financial checks | All 165 regular samples showed three venue sockets, 16 WebSocket listeners and two referenced timers. Twelve opens matched twelve closes. The final record matched the process resource baseline with zero tracked sockets and listeners, SQLite closed, no sidecars or writer marker, empty scratch, and no unhandled errors. The runner checked the $30 ceiling, paper-only mode, `executionReady: false`, empty wallet and financial tables, zero exposure, durable emergency latch, rejected Start while latched and reset before Start. [Deterministic financial evidence](#ops-02-regression-evidence) |
| Operator view | **Pending.** The runner's direct HTTP assertions used the isolated API at `127.0.0.1:61702`. The report marks dashboard evidence as requiring separate review. The run directory and workspace search had no matching screen captures or paired direct/proxy API observations. Browser artifacts from the older December 17 attempt belong to that run. |

Read-only verification parsed 228 JSONL records with Node, compared the embedded final and resource records to the report, and recomputed window medians. PowerShell `Get-ChildItem` and `rg` checked the evidence paths, run ID and API address. `Get-FileHash -LiteralPath` confirmed that the report and JSONL stayed byte-identical throughout the review. `git diff --check` passed. The review used saved records and the runner source at `fce4177`.

Hold `btceth2h` until the operator-view evidence from this run is available and accepted. OPS-02 remains TESTED. [Operator evidence checklist](OPS_02_PUBLIC_SOAK.md#dashboard-and-api-evidence)

## OPS-02 unattended dashboard evidence

Verified on Windows with Node 24.11.0 and pnpm 12.28.0 on the worktree based on `27cc58e`. The observer reuses the existing Vite proxy and an installed Chromium browser in a separate process. It captures a refreshed dashboard, pairs direct and proxied reads, checks paper-only status, latch and control eligibility, venue coverage and book health, and saves UTC timestamps with each capture. The worker keeps the existing runner verdict and marks the overall run failed when required dashboard evidence or clean observer shutdown is missing. Stage durations, view windows and growth, freshness and recovery gates remain in force.

| Verification | Result |
| --- | --- |
| `pnpm --filter @arbix/dashboard exec vitest run scripts/soak-observer.test.mjs --maxWorkers=2` | 14 passed. Covers all checkpoint types, two- and three-symbol coverage, the three-second dashboard stale threshold, wrong proxy identity, and missing or inconsistent views. |
| `pnpm --filter @arbix/market-engine exec vitest run src/ops/public-feed-dashboard.test.ts src/ops/public-feed-soak.test.ts src/ops/public-feed-api.test.ts src/ops/public-feed-outage.test.ts src/ops/public-feed-resources.test.ts --maxWorkers=2` | Seven passed, including explicit missing-browser failure with clean proxy teardown and isolated SQLite cancellation. |
| `pnpm --filter @arbix/market-engine typecheck` and `node --check apps/dashboard/scripts/soak-observer.mjs` | Passed. |
| Detached fixture `start short` | Passed at 20.010 s with 20/20 fresh fixture polls. Running and stopped evidence passed, and the browser, proxy, SQLite writer and launch lock closed. [Offline marker](../tmp/ops-02-background/85fb80b0-5dd6-48b2-9cb7-8ef29058845a/offline-fixture.json) [Report](../tmp/ops-02-background/85fb80b0-5dd6-48b2-9cb7-8ef29058845a/report.json) |
| Bounded offline checkpoint exercise | Passed all ten real-dashboard captures with intercepted public feeds, isolated SQLite and actual lifecycle transitions. Each capture has a timestamped PNG and paired responses. Visually checked the emergency screenshot against the capture record. [Observations](../tmp/ops02-dashboard-validation/checkpoints-eec31a53-ec3d-4e3f-b4ee-14396ef8be1d/dashboard/observations.jsonl) [Emergency screenshot](../tmp/ops02-dashboard-validation/checkpoints-eec31a53-ec3d-4e3f-b4ee-14396ef8be1d/dashboard/emergency-latched.png) [Teardown](../tmp/ops02-dashboard-validation/checkpoints-eec31a53-ec3d-4e3f-b4ee-14396ef8be1d/dashboard/teardown.json) |
| `git diff --check` and evidence hashes | Passed. The prior live BTC receipt and JSONL matched their recorded hashes. |

The first 12-second offline fixture demonstrated the failure path. The runner passed 46/46 polls and the overall process exited 1 when the observer read CSS-transformed badge text as a mismatch. The observer now reads the badge's underlying text. The failed fixture is retained. [Failure JSONL](../tmp/ops02-dashboard-fixture-cb07da37-4839-4fb9-965d-b8c85b6e79ca/events.jsonl)

For the detached check, the local `worker-fixture.mjs` preload was passed in `NODE_OPTIONS` before running `pnpm --filter @arbix/market-engine exec node --import tsx src/ops/public-feed-background.ts start short` and retrieving `report` for the returned run ID. For the ten-state exercise, `pnpm --filter @arbix/market-engine exec node --unhandled-rejections=strict --import tsx --import <file-URL-of-feed-fixture.mjs> ../../tmp/ops02-dashboard-validation/exercise.mjs <new-output-directory>` drives the same API and observer on fixtures. [Worker fixture](../tmp/ops02-dashboard-validation/worker-fixture.mjs) [WebSocket and REST fixture](../tmp/ops02-capacity-profile/feed-fixture.mjs) [Checkpoint exercise](../tmp/ops02-dashboard-validation/exercise.mjs)

Verification used offline feeds. The earlier live BTC run still lacks matching operator evidence and `btceth2h` remains gated. [Runbook](OPS_02_PUBLIC_SOAK.md#dashboard-and-api-evidence)

## OPS-02 observer RSS follow-up

**BTC stage FAIL. Dashboard PASS, 10/10.** Run `6b3aa8b3-ad6d-497a-9668-7e63a0fd6e83` on clean `956ed9e` completed 1,800.001 s with 1,689/1,690 fresh polls, all four drills and clean teardown. Initial synchronization took 2.043 s and the longest unplanned outage was 1.006 s. All ten timestamped PNGs and paired API observations passed. The worker exited 1 on the RSS gate. The earlier `a6cc1584-3c03-435c-83e4-b2eabc1cc27f` passed the measured gates and lacked matching dashboard evidence. OPS-02 remains TESTED pending a single run that passes both gates. [Failed receipt](../tmp/ops-02-background/6b3aa8b3-ad6d-497a-9668-7e63a0fd6e83/report.json) [Raw telemetry](../tmp/ops-02-background/6b3aa8b3-ad6d-497a-9668-7e63a0fd6e83/events.jsonl) [Dashboard evidence](../tmp/ops-02-background/6b3aa8b3-ad6d-497a-9668-7e63a0fd6e83/dashboard/observations.jsonl) [Previous runner pass](#ops-02-btc30-runner-pass-and-acceptance-review)

Read all 228 earlier records and 247 later records in Node. Each contains six warm-up and 165 regular resource samples. The earlier run supplied 164 fresh samples and the later run 165. Recomputing the first and last five fresh samples reproduced both reports. All values below are in MiB.

| Engine metric | Previous runner pass | Latest failed run |
| --- | ---: | ---: |
| RSS, first to last fresh window | 105.54 → 150.21 (+44.68) | 130.09 → 204.87 (+74.78) |
| Post-GC live heap | 19.84 → 22.45 (+2.61) | 19.99 → 23.82 (+3.82) |
| Physical V8 heap capacity | 40.99 → 93.49 (+52.50) | 56.99 → 159.44 (+102.45) |
| Node external memory | 4.55 → 4.70 (+0.15) | 4.53 → 5.29 (+0.76) |
| ArrayBuffers, included in external | 0.18 → 0.25 (+0.07) | 0.16 → 0.78 (+0.62) |
| Warm-up RSS min / median / max | 106.36 / 111.60 / 137.48 | 100.68 / 107.64 / 135.11 |
| Regular RSS min / median / max | 103.99 / 136.86 / 200.61 | 118.84 / 193.04 / 216.93 |
| Teardown RSS / physical V8 | 149.27 / 92.49 | 204.49 / 157.96 |

For regular samples grouped by zero through four completed drills, median RSS was 105.54 / 114.85 / 132.38 / 149.25 / 150.38 MiB earlier and 130.09 / 135.99 / 156.37 / 199.31 / 204.93 MiB later. Physical V8 heap capacity rose from 90.74 to 154.99 MiB around measured minute 9:47 in the later run, roughly 67 s after the socket-drop drill began, without a checkpoint or a catalogue timestamp change at that sample. It contracted during part of the emergency recovery and expanded again. The median immediate RSS change across forced GC was +0.09 MiB earlier and +0.05 MiB later. Both final engine resource lists contained only `Immediate` after teardown, with the later engine still at 204.49 MiB RSS. The series supports temporary allocation pressure and retained V8 capacity. It gives no evidence of a sustained live JavaScript heap or socket leak. The later run carried a child process handle and intermittently more TCP handles. The worker RSS samples measure the engine PID only. Neither historical run recorded separate OS memory samples for the dashboard processes.

Regular WebSocket transport and send queues were empty at sample time. An earlier receiver sample held 8,188 bytes, and both stale drills intentionally queued about 16 KiB per paused socket before resume. Both runs had the same 4,096-byte SQLite main file, 32,768-byte SHM, 222,512–243,112-byte WAL range and clean writer closure. V8 native malloc accounting peaked at 2.51 MiB in both. Transient external and ArrayBuffer peaks receded. These observations support the V8 capacity explanation for most of the RSS increase.

The ordinary dashboard overview sends eight API reads every 15 seconds and on refresh. Each observer checkpoint also reads three endpoints directly and through the proxy, with retries for state convergence. Installed Vite's HTTP proxy defaults to `agent: false` without an explicit agent. A 600-iteration offline replay used the Fastify API, updated fixture books and the real scanner. The baseline and pooled variants each served 4,800 harness requests, 520 dashboard/evidence requests, 4,889,680 serialized body bytes and 690 scans. The final scanner hash matched. Connection pooling reduced additional engine socket opens from 466 to six across both independent replays. Post-GC engine `heapTotal` fell from 88.84–89.59 MiB to 56.34–57.09 MiB across those replays, and V8 new-space capacity halved from 64 to 32 MiB. The saved uninstrumented replay shows RSS growth of 40.50 MiB with the default proxy and 2.82 MiB with the pool. The separate Vite child gained about 9 MiB in either mode.

Allocation sampling with collected objects included showed temporary Decimal operations, book sorting, validation and HTTP handling in both variants. The request and byte counts were identical. The uninstrumented replay recorded 38 minor and four major collections with the default proxy, and 41 minor and three major collections with the pool. The engine-only control finished near 54 MiB of `heapTotal`. A pooled control with fewer evidence calls finished near 60 MiB and showed no additional capacity benefit. Those controls informed the diagnosis. The shipped fix changes only observer transport, with a dedicated eight-socket pool destroyed at Vite teardown. It retains routine dashboard polling, paired reads and retries, every checkpoint, the engine workload and all acceptance gates. The accelerated replay isolates a reproducible cause of extra capacity and cannot attribute an exact share of the historical RSS failure or establish a live pass. [Replay source](../tmp/ops02-observer-profile/profile.mjs) [Proxy fixture](../tmp/ops02-observer-profile/vite-fixture.mjs) [Benchmark and profiles](../tmp/ops02-observer-profile/replay-32822bc5-fae0-4d80-ae2d-11ceff338f91.log)

Reproduce the replay from the repository root with the fixture scripts above.

```powershell
$env:TSX_DISABLE_CACHE = '1'
$profile = '../../tmp/ops02-observer-profile/profile.mjs'
foreach ($mode in 'engine', 'old', 'pooled', 'wire') {
    pnpm --filter @arbix/market-engine exec node --expose-gc --import tsx $profile $mode
}
foreach ($mode in 'old', 'pooled') {
    pnpm --filter @arbix/market-engine exec node --expose-gc --import tsx $profile $mode --sample-allocations
}
```

Verified on Windows, Node 24.11.0 and pnpm 12.28.0, on the worktree based on `956ed9e`.

| Command or exercise | Result |
| --- | --- |
| `pnpm --filter @arbix/dashboard exec vitest run scripts/soak-observer.test.mjs --maxWorkers=2` | 15 passed, including actual proxy connection reuse and closure, request/body preservation and rejection of writes before upstream. |
| `pnpm --filter @arbix/market-engine exec vitest run src/ops/public-feed-dashboard.test.ts src/ops/public-feed-soak.test.ts src/ops/public-feed-api.test.ts src/ops/public-feed-outage.test.ts src/ops/public-feed-resources.test.ts --maxWorkers=2` | Seven passed with regular Windows process permissions. The first sandboxed run had a `tsx` child fail at `uv_os_get_passwd`. |
| `pnpm typecheck` and `node --check` for the observer and its test | Passed. |
| `pnpm --filter @arbix/market-engine exec node --unhandled-rejections=strict --import tsx --import <feed-fixture-file-URL> ../../tmp/ops02-dashboard-validation/exercise.mjs <new-output-directory>` | All ten actual browser captures passed with paired responses, with clean browser, proxy and scratch teardown. [Offline captures](../tmp/ops02-observer-profile/checkpoints-d36cf51a-c14c-452d-9a5a-022ec618e19a/dashboard/observations.jsonl) [Teardown](../tmp/ops02-observer-profile/checkpoints-d36cf51a-c14c-452d-9a5a-022ec618e19a/dashboard/teardown.json) |
| `& ./tmp/ops02-observer-profile/detached-fixture.ps1` | The detached short preset passed 20/20 fixture polls over 20.003 s with both dashboard captures and clean teardown. Separate Windows working sets were 110.88–129.01 MiB for the worker, 107.60–133.43 MiB for the observer and 128.69–139.15 MiB for the Chromium root process. [Offline marker](../tmp/ops-02-background/0c95d620-baac-44d0-800d-f62862a40031/offline-fixture.json) [Report](../tmp/ops-02-background/0c95d620-baac-44d0-800d-f62862a40031/report.json) [Process samples](../tmp/ops-02-background/0c95d620-baac-44d0-800d-f62862a40031/process-memory-fixture.jsonl) |
| `git diff --check` and `Get-FileHash -LiteralPath` | Passed. Both historical receipts, both raw telemetry series and the failed run's observer observations retained their original hashes. |

Verification used intercepted public-feed fixtures. Run the public short check and approved `btc30` repeat on the operator network. Require the full duration, all four drills, all ten dashboard captures, clean teardown and passing freshness, resource and growth gates. Hold `btceth2h` until the repeat is accepted. [Exact operator commands](OPS_02_PUBLIC_SOAK.md#rss-follow-up)

## MKT-01 market-rule refresh acceptance

MKT-01 ran on the Windows worktree based on `fb65e0c` with public REST fixtures and temporary or in-memory SQLite stores. The registered prerequisites MD-01 and MD-02 were TESTED. OPS-02 remains TESTED with extended public soak pending.

| Check | Result |
| --- | --- |
| `pnpm --filter @arbix/market-engine exec vitest run src/runtime/market-engine-runtime.test.ts src/portfolio/paper-trade-executor.test.ts src/market/market-discovery.test.ts src/arbitrage/arbitrage-scanner.test.ts --maxWorkers=2` | 166 passed in 4 files |
| `pnpm --filter @arbix/market-engine exec vitest run --maxWorkers=2` | 537 passed in 34 files |
| `pnpm --filter @arbix/dashboard test --maxWorkers=2` | 68 passed in 10 files |
| `pnpm typecheck` and `pnpm build` | Passed |
| `git diff --check` | Passed |

Controlled clocks covered expiry precisely at five minutes, a wall-clock rollback, independent progress during partial discovery, valid rule changes, quarantine and restoration of venue eligibility, and cancellation during both Stop and emergency stop. The paper executor rejected an old copy of relaxed rules before reservation. In the durable test, expiry left SQLite byte-identical and the active hold intact. Reconciliation settled once and released the hold. The feed lifecycle suite measured one metadata timer alongside the two existing feed timers and zero timers after each of four teardown cycles.

Initial checks exposed a fixture assertion for the old two-timer baseline, an incomplete TypeScript result guard, and rendering of new diagnostic counters for older API responses. The final checks include those corrections. Public preflights and soak retries were outside this acceptance. [Engine suite](../tmp/mkt-01-acceptance-20261218-183137/engine-final.log) [Dashboard suite](../tmp/mkt-01-acceptance-20261218-183137/dashboard.log) [Typecheck](../tmp/mkt-01-acceptance-20261218-183137/typecheck-final.log) [Build](../tmp/mkt-01-acceptance-20261218-183137/build-final.log)

## MKT-02 Gate.io public spot acceptance

Gate.io public spot was approved on the Windows worktree based on `34401c0`. The opt-in engine requests the public currency-pair catalogue at Start and on the existing metadata refresh cadence. It maps tick and quantity precision, quantity and notional bounds, and market-order caps. The diagnostic estimate uses the published global VIP 0 taker rate of 0.1% in quote terms. Dynamic price bands, placement slippage and account-specific rates are outside the estimate. [Gate.io spot REST](https://www.gate.com/docs/developers/apiv4/en/spot/) [Published fee assumptions](https://www.gate.com/announcements/article/50390)

One shared `spot.obu` subscription supplies 50-level snapshots and deltas. A gap, malformed update or missed heartbeat invalidates Gate.io books and triggers a fresh subscription through bounded backoff. Metadata refresh issues one catalogue request per cycle against the documented limit of 200 public requests per endpoint per 10 seconds per IP. [Gate.io Spot WebSocket v4](https://www.gate.com/docs/developers/apiv4/ws/en/#order-book-v2) [Public REST limits](https://www.gate.com/docs/developers/apiv4/en/#frequency-limit-rule)

On 2026-12-18 at 18:49:18 UTC the standalone public BTC/USDT adapter probe received its first valid book in 776 ms, advanced the sequence in 798 ms, and measured 1 ms book age. The probe closed its socket and unregistered the book. The prior wire probe established that a snapshot can arrive before its acknowledgement and that deltas can omit either side. Fixture coverage includes these cases, gaps, staleness, reconnect, heartbeat timeout, rule limits and rejection at both the paper executor and capital configuration API. The initial integration fixture stalled under a fake I/O scheduler and passed with fake time limited to the clocks and timers under test. [Public probe output](../tmp/mkt-02-gate-acceptance/public-probe.log)

| Command | Result |
| --- | --- |
| `pnpm --filter @arbix/market-engine exec vitest run src/adapters/gate/gate-orderbook-client.test.ts src/market/market-discovery.test.ts src/arbitrage/arbitrage-scanner.test.ts --maxWorkers=2` | 26 passed |
| `pnpm --filter @arbix/dashboard exec vitest run src/api.test.ts --maxWorkers=2` | 16 passed |
| `pnpm --filter @arbix/market-engine exec vitest run --maxWorkers=2` | 542 passed in 35 files |
| `pnpm --filter @arbix/dashboard test --maxWorkers=2` | 69 passed in 10 files |
| `pnpm typecheck`, `pnpm build`, and `git diff --check` | Passed |

Tests used fixture data and isolated or in-memory SQLite stores. Gate.io acceptance covers public diagnostics. OPS-02 extended soak remains pending, and MKT-03 still depends on that acceptance. [Engine results](../tmp/mkt-02-gate-acceptance/engine.log) [Dashboard results](../tmp/mkt-02-gate-acceptance/dashboard.log)

## Offline profitability and lightweight operation

Verified on the working tree based on `6bc11d2`, with Node 24.11.0 and pnpm 12.28.0. Vitest ran serially with at most one worker at a time. The API persistence cases used isolated temporary SQLite stores.

| Command or check | Result |
| --- | --- |
| `pnpm --filter @arbix/market-engine exec vitest run src/arbitrage/paper-profitability-replay.test.ts src/arbitrage/arbitrage-scanner.test.ts src/api/server-config.test.ts src/api/server-runtime.test.ts --pool=threads --maxWorkers=1 --no-file-parallelism` | **53 passed** in four files. Covers paired-budget and margin rejection, liquidity and rule checks, UTC coverage, episode deduplication, invalid capture input and validation before SQLite startup. The first pass exposed a string-to-Decimal conversion error in the replay, which was corrected and rerun. |
| `pnpm --filter @arbix/dashboard exec vitest run src/api.test.ts src/components/shell.test.tsx scripts/soak-observer.test.mjs --pool=threads --maxWorkers=1 --no-file-parallelism` | **45 passed** in three files. The request assertions measured three reads for Order Books, four for Scanner and eight in the full profile. Route changes cancelled the prior refresh. |
| `pnpm --filter @arbix/market-engine typecheck` and `pnpm --filter @arbix/dashboard typecheck` | Both passed. |
| `pnpm --filter @arbix/market-engine --silent paper:screen <synthetic-capture.jsonl> --max-frames 1` | Passed on the one-frame example with synthetic data. It produced 5,000 ms scheduled, 2,000 ms fresh, one scan and a conservative per-cycle estimate of 0.5391 USDT. The restricted Windows run failed in the existing `tsx` user lookup. The retry with normal process permissions passed. The scratch file was removed. |
| `node --check apps/dashboard/scripts/soak-observer.mjs` and `git diff --check` | Passed. |

The new evidence covers screening and scoped requests. Market profitability, production resource measurements, full suites, production build, browser runs, public probes and soaks remain outside this batch. OPS-02 stays IMPLEMENTED / TESTED with extended acceptance pending. [Current handoff](CURRENT_HANDOFF.md) · [Roadmap](DEVELOPMENT_ROADMAP.md)

## Bounded BTC/USDT paper validation

On 2026-12-20, the working tree based on `3814af5` collected two 30-second Binance/Bybit public captures with `pnpm --filter @arbix/market-engine --silent paper:validate --seconds 30 --out-dir <new-scratch-directory>`. The CLI used two BTC/USDT subscriptions, a 250 ms sample cadence, a 250 ms minimum recheck delay and a new file-backed SQLite store per capture. Default estimated taker fees were 10 bps per leg. The validation applied the existing 0.01 USDT minimum net profit, venue-local balance checks and runtime-owned durable admission and settlement.

The 10:38:12.244 UTC capture had fresh data for all 30 seconds and 117 scans, but every quote was blocked by incomplete rules. Binance used boolean market-notional flags and Bybit provided `basePrecision` in place of `qtyStep`. Corrected discovery to consume those fields and Bybit's published market quantity cap, with the existing rule checks in force. The first receipt is connectivity and diagnosis evidence. [First report](../tmp/btc-paper-validation-20261220-103808290/report.json) · [Binance filter documentation](https://developers.binance.com/en/docs/products/spot/filters) · [Bybit instrument documentation](https://bybit-exchange.github.io/docs/v5/market/instrument)

| Metric | Corrected 10:40:51.028 UTC capture |
| --- | --- |
| Coverage and frequency | 27.460 of 30.000 seconds with fresh paired depth (91.5%). 101 changed-book frames and scans, with 202 rule-valid direction quotes. Zero after-fee opportunities, funded episodes, guarded execution attempts and settled fills. |
| Strongest quotes | Binance buy and Bybit sell produced a best estimate of −0.0192981537 USDT after 0.0194724537 USDT estimated fees. Bybit buy and Binance sell produced −0.0181595148 USDT after 0.0194783148 USDT estimated fees. Depth impact at these quotes was zero. Realized delay and fill slippage were unobserved. |
| Inventory and capital | 0.00021 BTC per leg, about 9.74 USDT. Each venue started with 12 USDT and 0.00025882 BTC at a 46,362.56 USDT starting mark, totaling 47.9991155584 USDT with the 1:1 USD research assumption. The 48 USDT active limit assigned 24 USDT per venue. At the best quote in each direction a single cycle would fit with a paired hold of about 19.50 USDT. The starting balances would support only one consecutive cycle in the same direction at that size. |
| Durable result | Settled net P&L and charged fees both 0 USDT. Reopening the scratch store confirmed zero cycles, wallet movements and active holds, with a stopped control marker. Initial and final balances matched. |

The offline `paper:screen <capture.jsonl> --max-frames 150` check independently reproduced 101 scans, 202 unprofitable directions, zero episodes and 27.460 seconds of fresh paired coverage. Capture SHA-256 is `3B1BA339B3FDDA684B4F030813C4FB3A0CA5243D2E9876807E956F4BBD9044BD`. [Corrected report](../tmp/btc-paper-validation-20261220-104046959/report.json) · [Capture](../tmp/btc-paper-validation-20261220-104046959/capture.jsonl) · [Screen receipt](../tmp/btc-paper-validation-20261220-104046959/screen.json)

| Command | Result |
| --- | --- |
| `pnpm --filter @arbix/market-engine exec vitest run src/ops/paper-validation.test.ts src/arbitrage/arbitrage-scanner.test.ts src/arbitrage/paper-profitability-replay.test.ts src/market/market-discovery.test.ts src/runtime/market-engine-runtime.test.ts --pool=threads --maxWorkers=1 --no-file-parallelism` | **58 passed** in five files. A synthetic delayed candidate settled through the guarded executor, with 0.2799 USDT net, 0.0201 USDT fees, 0.1 USDT adverse delay and zero depth impact. The reloaded fixture confirmed one settled cycle and released holds. The next same-direction candidate was blocked by local inventory. |
| `pnpm --filter @arbix/market-engine typecheck` and `git diff --check` | Passed. The typecheck initially flagged a nullable filter reference. Optional access corrected it. |

This window records no profitable BTC/USDT opportunity at the tested size and fees. Broader opportunity frequency, realized slippage on real-market paper fills, profitability and production resource acceptance remain open. Verification used two bounded public captures and serial focused tests. Full suites, profiling and OPS-02 soaks were outside this batch. OPS-02 remains IMPLEMENTED / TESTED with extended acceptance pending.

## PROF-02 multi-window research

| Command | Result on the worktree based on `10bbfb8` |
| --- | --- |
| `pnpm --filter @arbix/market-engine exec vitest run src/ops/paper-research-study.test.ts src/ops/paper-validation.test.ts src/arbitrage/arbitrage-scanner.test.ts src/arbitrage/paper-profitability-replay.test.ts src/runtime/market-engine-runtime.test.ts --pool=threads --maxWorkers=1 --no-file-parallelism` | **53 passed** in five files. Coverage includes the common quantity grid, reuse of depth and clock across sizes, preselected UTC times, lock contention and release, ordered claims, guarded rechecks, persisted inventory, rejection reporting, and deterministic aggregation that detects altered capture evidence. |
| `pnpm --filter @arbix/market-engine typecheck` | Passed. An initial typecheck exposed the need to type the new venue-local seed inventory explicitly. |
| `git diff --check` | Passed. |

The study integration used two short synthetic fixture slots with one isolated SQLite ledger. Three alternatives shared one directional episode and made one guarded attempt. Closing and reopening preserved the depleted buy-side cash, so the second fixture slot recorded an inventory rejection. An unrecorded slot produced no financial total. These are behavior checks. A real four-window capture, production CPU/RSS measurements, profiling, full suites and OPS-02 soaks were outside this batch. [Operator commands](LEGACY_ARBITRAGE_REFERENCE.md#prof-02-multi-window-btcusdt-research)

## On-demand Windows local operation

Verified on the working tree based on `95f544c` with Node 24.11.0, pnpm 12.28.0 and Windows PowerShell. All tests ran with `--pool=threads --maxWorkers=1 --no-file-parallelism`.

| Command or check | Result |
| --- | --- |
| `pnpm --filter @arbix/market-engine exec vitest run src/api/local-operation.test.ts src/api/server-shutdown.test.ts src/api/app.test.ts src/api/dev-api.test.ts src/runtime/market-engine-runtime.test.ts src/adapters/gate/gate-orderbook-client.test.ts src/arbitrage/arbitrage-scanner.test.ts src/ops/paper-research-study.test.ts --pool=threads --maxWorkers=1 --no-file-parallelism` | The restricted run passed 73 tests. The single watcher child failed in tsx's Windows user lookup. |
| `pnpm --filter @arbix/market-engine exec vitest run src/api/dev-api.test.ts --pool=threads --maxWorkers=1 --no-file-parallelism` with normal process permissions | Passed. Explicit startup, watched restart and persisted emergency reset all worked against fixtures. |
| `pnpm --filter @arbix/market-engine exec vitest run src/api/local-operation.test.ts src/api/server-shutdown.test.ts --pool=threads --maxWorkers=1 --no-file-parallelism` | Nine passed after adding the SQLite-close failure regression, bringing the distinct engine total to 75. |
| `pnpm --filter @arbix/dashboard exec vitest run src/api.test.ts src/components/shell.test.tsx --pool=threads --maxWorkers=1 --no-file-parallelism` | 30 passed. |
| `pnpm --filter @arbix/market-engine typecheck`, `pnpm --filter @arbix/dashboard typecheck`, PowerShell `Parser.ParseFile` on `scripts/Start-Arbix.ps1`, and `git diff --check` | Passed. |
| Loopback fixture smoke with `node --input-type=module -` | Forked the actual local API entry, built and fetched the dashboard and bundle at `127.0.0.1:5173`, confirmed STOPPED with no market discovery, rejected a second launch and started only through the explicit POST. IPC disconnect used the shared shutdown path. The child exited 0 and the private SQLite writer marker and WAL/SHM files were gone. The first smoke harness waited on the wrong child event and was rerun using process exit. |
| Forced-exit fixture smoke with `node --input-type=module -` | Explicitly armed a fixture API and terminated only its owned process. There was no clean-close announcement. The writer marker survived, the next API reported a stale absent owner and blocked Start, and the explicit recovery CLI removed the marker from that isolated store. Reopen reported the durable interrupted latch. Reset left the runtime STOPPED. |

Both subprocess smoke checks used offline market fixtures and temporary stores. A full Windows shutdown or power loss, real market feeds, full suites, stress tests and OPS-02 soaks were outside this batch. OPS-02 remains IMPLEMENTED / TESTED with extended acceptance pending. [Operator workflow](LEGACY_ARBITRAGE_REFERENCE.md#on-demand-local-operation-on-windows)

## On-demand opportunity history

Tested the working tree based on `da53e0f` with Node 24.11.0 and pnpm 12.28.0 on Windows. Each Vitest command used `--pool=threads --maxWorkers=1 --no-file-parallelism`.

| Command | Result |
| --- | --- |
| `pnpm --filter @arbix/market-engine exec vitest run src/arbitrage/opportunity-recorder.test.ts src/api/local-operation.test.ts src/persistence/database.test.ts` | 17 passed, two writer-lock subprocess checks failed. A standalone `node --import tsx --input-type=module --eval 'process.exit(0)'` reproduced the sandboxed `uv_os_get_passwd` ENOMEM before loading project code. |
| `pnpm --filter @arbix/market-engine exec vitest run src/persistence/database.test.ts --testNamePattern 'blocks a second process\|serializes recovery'` outside the sandbox | Both previously blocked tests passed. |
| `pnpm --filter @arbix/market-engine exec vitest run src/portfolio/paper-trade-executor.test.ts --testNamePattern 'reviews and onboards populated'` | Both legacy schema fixtures passed. |
| `pnpm --filter @arbix/market-engine exec vitest run src/arbitrage/opportunity-recorder.test.ts src/api/local-operation.test.ts src/persistence/database.test.ts src/portfolio/paper-trade-executor.test.ts --testNamePattern 'deduplicates ordered\|batches writes\|retains a failed\|serves the local\|blocks an interrupted ledger\|creates and reopens\|adds the wallet baseline schema\|reviews and onboards populated'` | Nine focused cases passed after the final lifecycle and schema edits. |
| `pnpm --filter @arbix/dashboard exec vitest run src/api.test.ts src/components/shell.test.tsx src/pages/ArbitrageScanner.test.tsx` | 37 passed. The full profile made eight reads and the lightweight Scanner profile made four. |
| `pnpm --filter @arbix/dashboard exec vitest run src/pages/ArbitrageScanner.test.tsx --testNamePattern 'shows persisted UTC history'` | One case passed after the final history layout edit. |
| `pnpm --filter @arbix/market-engine typecheck`, `pnpm --filter @arbix/dashboard typecheck`, and `git diff --check` | Passed after the final edits. |

Fixtures covered the existing scan path, idle and stopped requests, ordered-route deduplication, a UTC hour rollover, sparse diagnostic counts, bounded retention, durable reload, and atomic failure and retry. Fixtures used temporary SQLite stores and synthetic observations. Public market capture, production resource measurements, stress tests, full suites and soaks were outside this batch. PROF-02 retains its separate research ledger and workflow. OPS-02 extended acceptance remains pending. [Operator guide](LEGACY_ARBITRAGE_REFERENCE.md#opportunity-history)

## Operator-session profitability research

Tested the worktree based on `952b04a` with Windows, Node 24.11.0 and pnpm 12.28.0. Each Vitest command used `--pool=threads --maxWorkers=1 --no-file-parallelism`.

| Command | Result |
| --- | --- |
| `pnpm --filter @arbix/market-engine exec vitest run src/arbitrage/opportunity-recorder.test.ts src/api/local-operation.test.ts src/persistence/database.test.ts src/portfolio/paper-trade-executor.test.ts src/runtime/market-engine-runtime.test.ts --testNamePattern 'arbitrary session coverage\|deduplicates ordered routes\|batches writes\|retains a failed batch\|serves the local dashboard\|blocks an interrupted ledger\|creates and reopens\|opens a v3 store\|reviews and onboards populated\|runtime shutdown times out'` | 11 passed. Covered lifecycle, v3 upgrade, older wallet onboarding, and the existing timeout gate. |
| `pnpm --filter @arbix/dashboard exec vitest run src/pages/ArbitrageScanner.test.tsx` | Seven passed. The session fixture displays observed time, fresh scans, positive estimates and negative settled P&L separately. |
| `pnpm --filter @arbix/market-engine exec vitest run src/arbitrage/opportunity-recorder.test.ts src/api/local-operation.test.ts src/runtime/market-engine-runtime.test.ts --testNamePattern 'arbitrary session coverage\|batches writes\|retains a failed batch\|serves the local dashboard\|runtime shutdown times out'` | Five passed after extending coverage for a settled paired loss absent from the success trade list, and for atomic session report retry. |
| `pnpm --filter @arbix/market-engine typecheck` and `pnpm --filter @arbix/dashboard typecheck` | Both passed. Engine typecheck passed again after the final logic edits. |
| `git diff --check` | Passed. |

The isolated fixtures separated pre-session cycles, unresolved and reserved cycles, zero fills, paired wins and losses, and a recovery settled during simulated drain. They verified that gaps over 30 seconds and drain time contribute no sampled duration, and that the report retention limit survives a SQLite reopen. Independent operational acceptance and real market profitability evidence remain open. The PROF-02 workflow remains optional. OPS-02 extended acceptance remains pending. [Session research](LEGACY_ARBITRAGE_REFERENCE.md#session-profitability-research)

## PAPER-01 automated paper execution

Tested the worktree based on `6915a11` with Windows, Node 24.11.0 and pnpm 12.28.0. Each Vitest command used `--pool=threads --maxWorkers=1 --no-file-parallelism`.

| Command | Result |
| --- | --- |
| `pnpm --filter @arbix/market-engine exec vitest run src/runtime/market-engine-runtime.test.ts --testNamePattern 'PAPER-01'` and a repeat with `--testNamePattern 'PAPER-01.*parks on'` | The initial pass had ten successes and two fixture failures. The targeted repeat exposed invalid simulated leg-outcome values. The fixture now passes the executor's supported outcome objects. |
| `pnpm --filter @arbix/market-engine exec vitest run src/runtime/market-engine-runtime.test.ts src/portfolio/paper-trade-executor.test.ts --testNamePattern 'PAPER-01\|persists paired fills and releases\|persists recovery once\|keeps fully hydrated unresolved\|runtime shutdown times out\|restores the interrupted-run guard'` | 17 passed after the fixture correction. |
| `pnpm --filter @arbix/market-engine exec vitest run src/runtime/market-engine-runtime.test.ts src/portfolio/paper-trade-executor.test.ts --testNamePattern 'PAPER-01\|blocks subsequent mutations\|persists paired fills and releases\|persists recovery once\|keeps fully hydrated unresolved\|runtime shutdown times out\|restores the interrupted-run guard'` | 21 passed with stale and expired rechecks and the existing durable write-failure cases. |
| `pnpm --filter @arbix/market-engine exec vitest run src/runtime/market-engine-runtime.test.ts --testNamePattern 'PAPER-01.*settles one fresh'` | Passed after adding the duplicate-book replay check on a reopened SQLite ledger. |
| `pnpm --filter @arbix/dashboard exec vitest run src/components/shell.test.tsx src/pages/ArbitrageScanner.test.tsx --testNamePattern 'shows paper automation\|shows persisted UTC history'` | Both passed. The dashboard separates automation estimates from ledger-settled P&L. |
| `pnpm --filter @arbix/market-engine typecheck`, `pnpm --filter @arbix/dashboard typecheck`, and `git diff --check` | Passed. |

The coordinator fixtures used synthetic book updates, fake clocks and isolated paper SQLite files. They covered default-off and memory-only operation, one guarded fill and durable release, repeated book updates and diagnostic reads, lost profitability, unchanged and stale evidence, disconnection, deadline expiry, and venue-local inventory and capital denials. Stop, Emergency stop and process exit canceled pending work. Partial and failed leg outcomes paused the coordinator and preserved the committed ACTIVE reservation through reopen. The existing executor regressions verified durable write failures and guarded recovery. Synthetic results establish behavior. Public operating acceptance, resource measurement and market-driven filled profitability are pending. No soak or stress test was run. OPS-02 remains pending. [Operator guide](LEGACY_ARBITRAGE_REFERENCE.md#paper-01-automated-paper-execution)

## PAPER-02 independent Windows operating acceptance

**PASS for bounded, fixture-backed operation on Windows.** Ran on clean implementation commit `81ef668` on 2026-12-21 local time, with Node 24.11.0 and pnpm 12.28.0. The actual `Start-Arbix.ps1` launched Vite's built dashboard and the combined loopback API on port 5173. The acceptance harness supplied deterministic REST catalogue/snapshot data and routed the real public WebSocket adapters to a loopback feed. All paper databases were isolated. The coordinator received candidates from the normal scanner and owned the admission calls. Production code required no changes.

| Acceptance check | Independent result |
| --- | --- |
| Default off and opt-in | The default launcher started STOPPED and then produced a qualifying scanner result with zero submissions and zero settlements. With `ARBIX_ENABLE_PAPER_AUTOMATION=1`, the launcher started STOPPED with automation idle and zero feed connections. The dashboard's Start API route opened feeds. |
| Candidate and delayed revalidation | Controlled Binance/Bybit BTC/USDT books produced a 0.10985 USDT net estimate. An unchanged book pair was rejected. With a newer sell book, the normal depth path repriced the candidate and the guarded executor settled it. The fill was observed 1,269 ms after the initial fixture frame, including discovery throttling and HTTP observation delay. The fake-clock regressions covered the 250 ms recheck, stale or disconnected books, loss of profit and the one-second pending deadline. |
| Deduplication, inventory and capital | Repeated matching book frames and diagnostic reads kept the submission count and resolved cycle count at one. Identical recheck evidence remained a duplicate across SQLite reopen in the focused fixture. Inventory and capital denial fixtures each created zero cycles and zero reservations. The loopback exercised a 42 USDT global allocation and a 50 USD startup ceiling. |
| Durable settlement | 0.0005 BTC settled at a 20 USDT buy debit before fees and 20.155 USDT gross sale. Fees were 0.040155 USDT, net was 0.114845 USDT and the paired reservation of 20.175155 USDT per venue was RELEASED. A read-only SQLite reopen confirmed one resolved cycle, six wallet movements, integrity `ok` and balances of 0.0005 BTC and 0.98 USDT at Binance, and 0 BTC and 20.134845 USDT at Bybit. |
| Stop and Emergency stop | Each control canceled an observed pending recheck with zero submissions. Stop confirmed STOPPED. The emergency latch persisted and Start returned HTTP 409 before explicit reset. At confirmed launcher close the writer marker and sidecars were absent. The later read-only SQLite inspection could recreate WAL/SHM sidecars. The harness delivered a fixture newline to the normal readline handler because redirected PowerShell stdin did not reach the native Node process. |
| Partial and failed legs | The focused PAPER-01 fixtures injected the executor's partial and failed outcomes. Automation paused and the ACTIVE reservation survived reopen. Independently, an actual launcher run injected a sell-side SQLite write failure after the buy commit. The coordinator paused with one unresolved cycle, a 20.175155 USDT ACTIVE hold, three committed buy wallet movements and zero settled trades. The existing guarded recovery fixtures verified single accounting and release after durable resolution. |
| SQLite reopen and interrupted recovery | The harness terminated only its own armed processes and verified their PIDs were absent. The existing stale-writer CLI recovered the scratch markers. A reopened flat ledger preserved its prior fill and required explicit reset. The reopened interrupted sell-failure ledger retained the filled buy, full pending sell and ACTIVE hold. Start and reset returned HTTP 409, Stop returned HTTP 503 and launcher exit was 1 without a confirmed-close message. No new trade or recovery was submitted on restart. |
| Estimated and settled P&L | The live same-origin diagnostic reply showed the 0.10985 USDT estimate and no settled result. The finalized report showed 0.114845 USDT from one settled cycle separately. The built dashboard and assets loaded, and focused rendered dashboard tests checked the automation state, estimate labels and separate session settlement field. |

| Command | Result |
| --- | --- |
| `node tmp/paper-02-20261221/windows-acceptance.mjs` | Passed under normal Windows permissions. The first sandboxed attempt failed in tsx with `uv_os_get_passwd` ENOMEM. Two harness setup attempts corrected the OKX fixture hostname and PowerShell newline delivery. |
| `node tmp/paper-02-20261221/windows-acceptance.mjs --fault-only` | Passed under normal Windows permissions. One injected sell-write fault and interruption with unresolved exposure. |
| `pnpm --filter @arbix/market-engine exec vitest run src/runtime/market-engine-runtime.test.ts src/portfolio/paper-trade-executor.test.ts src/api/local-operation.test.ts src/arbitrage/opportunity-recorder.test.ts --testNamePattern 'PAPER-01\|blocks subsequent mutations\|persists recovery once\|keeps fully hydrated unresolved\|keeps an unknown exchange outcome\|blocks an interrupted ledger\|arbitrary session coverage' --pool=threads --maxWorkers=1 --no-file-parallelism` | 21 passed. |
| `pnpm --filter @arbix/dashboard exec vitest run src/components/shell.test.tsx src/pages/ArbitrageScanner.test.tsx --testNamePattern 'shows paper automation\|shows persisted UTC history' --pool=threads --maxWorkers=1 --no-file-parallelism` | Two passed. |
| `git diff --check` | Passed for the documentation updates. |

The opted-in fault session sampled about 114 MiB RSS and 1.327 CPU seconds accumulated from process launch at the sample. This is one short process sample. Sustained resource behavior, real public-feed candidate admission and market-driven profitability remain unverified. PAPER-01 stays disabled by default. OPS-02 extended acceptance remains pending. [Operator procedure](LEGACY_ARBITRAGE_REFERENCE.md#paper-02-operator-check) · [Local Windows receipt](../tmp/paper-02-20261221/receipt-1797790201694.json) · [Local fault receipt](../tmp/paper-02-20261221/receipt-1797790332877.json)

## Paper Execution Monitor

Tested the working tree based on `e5ae2a5` on Windows. Vitest commands used `--pool=threads --maxWorkers=1 --no-file-parallelism`.

| Command | Result |
| --- | --- |
| `pnpm --filter @arbix/market-engine exec vitest run src/runtime/market-engine-runtime.test.ts src/api/local-operation.test.ts src/arbitrage/opportunity-recorder.test.ts --testNamePattern 'PAPER-01\|serves the local dashboard\|arbitrary session coverage'` | 16 passed in the initial focused run. |
| `pnpm --filter @arbix/market-engine exec vitest run src/runtime/market-engine-runtime.test.ts src/api/local-operation.test.ts src/arbitrage/opportunity-recorder.test.ts src/portfolio/capital-allocation-manager.test.ts --testNamePattern 'PAPER-01\|serves the local dashboard\|arbitrary session coverage\|exact USD 50 boundary\|rejects an active global limit above\|runtime shutdown times out'` | 19 passed after the final compact tracker read. |
| `pnpm --filter @arbix/dashboard exec vitest run src/pages/PaperExecutionMonitor.test.tsx src/components/shell.test.tsx src/api.test.ts --testNamePattern 'reads one scoped\|shows paper automation\|polls only statuses'` | Three passed in both focused runs. Verified that the monitor requests one scoped status URL even in the full dashboard profile, and the standard full refresh still uses eight reads. |
| `pnpm --filter @arbix/market-engine typecheck`, `pnpm --filter @arbix/dashboard typecheck`, and `git diff --check` | Passed. |

Fixtures checked that reading the monitor leaves the scanner idle, exposes a pending recheck and its repriced result, and shows partial and failed leg details with an ACTIVE hold. The successful fixture showed the 0.2799 USDT signal estimate, a 0.3798 USDT recheck estimate, estimated gross slippage of −0.1 USDT, and 0.3798 USDT independently reported by the finalized paper session. The dashboard fixture exercised separate signs for an estimate and a settled result, unavailable book coverage, fee data and residual exposure. Process resource fields are point-in-time telemetry. Fill slippage, public market results and extended OPS-02 acceptance remain outside this evidence. [Operator guide](LEGACY_ARBITRAGE_REFERENCE.md#paper-execution-monitor)

## PAPER-03 public-market trial preflight

**Offline preflight passed. Public trial awaits explicit operator Start.** Tested the worktree based on `b2df24d` with synthetic book and catalogue fixtures, fake clocks and isolated SQLite files. Startup was tested with and without the separate automation flag. Fixtures verified a lower protected ceiling, funded common sizing, pre-feed refusal when no size was legal, one guarded submission, and timed Stop with a persisted confirmed-stop state. Expiry during stalled discovery produced zero adapter starts. A failing fixture with Binance-style price limits exposed a startup sizing error. Sizing now validates the reference notional and quantity before feeds open. The scanner and executor still enforce price limits and ticks on the book levels, and the focused rejection fixture confirmed zero submissions for an out-of-bounds price.

| Check | Result |
| --- | --- |
| `pnpm --filter @arbix/market-engine exec vitest run src/runtime/market-engine-runtime.test.ts src/api/server-runtime.test.ts src/portfolio/capital-allocation-manager.test.ts --testNamePattern 'PAPER-03\|PAPER-01\|exact USD 50 boundary\|environment ceiling above USD 50' --pool=threads --maxWorkers=1 --no-file-parallelism` | 21 passed before adding explicit price-bound fixtures. An initial narrower run exposed stale fixture books after advancing the fake clock while STOPPED. Refreshing those books at Start corrected the fixture. |
| `pnpm --filter @arbix/market-engine exec vitest run src/runtime/market-engine-runtime.test.ts --testNamePattern 'PAPER-03 uses only' --pool=threads --maxWorkers=1 --no-file-parallelism` | Reproduced the pre-feed sizing failure with configured Binance-style price bounds. |
| `pnpm --filter @arbix/market-engine exec vitest run src/runtime/market-engine-runtime.test.ts src/api/server-runtime.test.ts src/portfolio/capital-allocation-manager.test.ts src/ops/paper-research-study.test.ts --testNamePattern 'PAPER-03\|PAPER-01\|exact USD 50 boundary\|environment ceiling above USD 50\|common venue grid' --pool=threads --maxWorkers=1 --no-file-parallelism` | 23 passed after the sizing fix, including the executable price-bound rejection and shared-grid regression. |
| `pnpm --filter @arbix/market-engine exec vitest run src/portfolio/paper-trade-executor.test.ts --testNamePattern 'persists paired fills and releases\|retries a committed recovery after restart' --pool=threads --maxWorkers=1 --no-file-parallelism` | Both passed. Verified durable release and an idempotent recovery retry after restart in existing fixtures. |
| `pnpm --filter @arbix/dashboard exec vitest run src/pages/PaperExecutionMonitor.test.tsx src/components/shell.test.tsx --testNamePattern 'reads one scoped\|shows paper automation' --pool=threads --maxWorkers=1 --no-file-parallelism` | Two passed. Verified monitor trial bounds, Stop deadline, and retained engine controls. |
| `pnpm --filter @arbix/market-engine typecheck`, `pnpm --filter @arbix/dashboard typecheck`, `git diff --check`, and PowerShell parser check of the runbook | Passed. The initial engine typecheck flagged an unreachable state comparison. An explicit return after pausing an unresolved execution resolved it. |

No public REST or WebSocket requests, live market evidence, automated operator Start, long soaks, stress tests or full-suite reruns were part of this batch. Complete the [operator runbook](PAPER_03_OPERATOR_RUN.md) to add real-market evidence. A no-candidate outcome can verify feed and lifecycle operation. Genuine rechecks, settled P&L and real interruption/recovery remain conditional on the events observed. Leave OPS-02 pending.

## PAPER-03 resource-safety corrections

**Ready for manual preflight after operator approval.** Verified the worktree based on `1c592fd` on Windows. The prebuild fixtures used a mocked Vite subprocess and isolated checkout directories. They covered reuse on launch and reopen, missing and stale inputs, copied or altered artifacts, failed preparation preserving a verified build, and the ordinary build path outside PAPER-03. The Binance fixtures used mocked fetch and sockets. Stop aborts the snapshot, waits for request cleanup and socket closure, ignores late headers and bodies, and permits normal synchronization on an explicit restart. The runbook reads allocations from the existing scoped status response.

| Command | Result |
| --- | --- |
| `pnpm --filter @arbix/market-engine exec vitest run src/api/local-dashboard.test.ts src/adapters/orderbook-adapter-shutdown.test.ts --testNamePattern 'local PAPER-03 dashboard artifacts\|Binance\|shares one pending shutdown operation' --pool=threads --maxWorkers=1 --no-file-parallelism` | 10 passed, 7 outside the filter. The initial run exposed a fixture waiting for Stop before releasing its mocked response. The fixture now releases the response during Stop and checks that the body is ignored. |
| `pnpm --filter @arbix/market-engine typecheck` | Passed after replacing the test-only promise helper with an ES2022-compatible deferred promise. |
| `pnpm --filter @arbix/dashboard typecheck` | Passed. |
| PowerShell `Parser.ParseInput` on the six operator runbook blocks and `git diff --check` | Passed without executing the runbook commands. |

Real Vite preparation, combined launch and reopen, socket cancellation on the public network, PC resource headroom and market outcomes remain unverified for this batch. No API, dashboard, public feeds, automation or paper trades were started. No resource measurements were taken. OPS-02 remains pending. [Operator runbook](PAPER_03_OPERATOR_RUN.md)

## PAPER-03 first supervised public trial

**Acceptance remains open.** The operator approved one trial on clean `aff0d57` on December 21 local time. An ordinary STOPPED ArbiX session initially owned port 5173. The operator confirmed closing it, and the port was free before preparation. With no cached receipt present, the separate preparation command built the dashboard once. The trial launch and the subsequent reopen both used that prebuild. The Binance public REST reference was 46844.99 USDT/BTC. [Runbook](PAPER_03_OPERATOR_RUN.md) · [Reference](../tmp/paper-03-0ed7c04b7c17442593e68ef8b861ea7c/reference.json)

| Check | Result | Observed evidence |
| --- | --- | --- |
| Isolated launch and profile | PASS | New file-backed SQLite, STOPPED, automation explicitly enabled and idle, zero configured adapters, and zero active or unresolved cycles. The effective paired ceiling was 40 USDT with 20 USDT per venue, below the source-verified USD 50 hard cap. The status reported the 90-second deadline policy and one-submission limit. Initial inventory was 20 Binance USDT and 0.00038424 Bybit BTC. [Preflight](../tmp/paper-03-0ed7c04b7c17442593e68ef8b861ea7c/preflight-monitor.json) · [Initial paper portfolio](../tmp/paper-03-0ed7c04b7c17442593e68ef8b861ea7c/preflight-portfolio.json) |
| Public feeds and scanner | PASS for sampled operation | Start was accepted at `2026-12-20T19:42:39.668Z`. Bybit synchronized on its first connection. Binance's first handshake hit its 20-second timeout and the adapter synchronized on reconnect. Both BTC/USDT books were fresh in one of 12 RUNNING snapshots, first observed at `19:43:04.361Z`. The 0.00032 BTC scan recorded two non-profitable directions and zero positive candidates. Earlier sampled rejections reported disconnected books. [Running monitor](../tmp/paper-03-0ed7c04b7c17442593e68ef8b861ea7c/running-monitor.json) · [Observation trace](../tmp/paper-03-0ed7c04b7c17442593e68ef8b861ea7c/observations.json) |
| Host resource thresholds | PASS for the sampled interval | Twenty-five host samples during the trial recorded mean CPU 11.96%, peak CPU 34.44%, and minimum available RAM 2.82 GiB. The loopback monitor trace had no read failures and the sampler did not request Stop. Peak sampled API RSS was 112.87 MiB across the observation trace and cumulative API CPU at the final snapshot was 2.202 s since launch. Full-window and sustained host resource behavior remain unmeasured. [Observation trace](../tmp/paper-03-0ed7c04b7c17442593e68ef8b861ea7c/observations.json) |
| Runtime Stop and financial reconciliation | PASS | The session ended at `19:43:04.879Z`, 25.211 s after accepted Start. The finalized report recorded `stopConfirmed=true`, zero configured adapters, zero active and unresolved cycles, zero submissions, zero exposure and no reservations. Paper balances matched the initial inventory, and the durable report showed 0 cycles and 0 USDT settled net P&L. [Final monitor](../tmp/paper-03-0ed7c04b7c17442593e68ef8b861ea7c/final-monitor.json) · [Final portfolio](../tmp/paper-03-0ed7c04b7c17442593e68ef8b861ea7c/final-portfolio.json) · [Final capital](../tmp/paper-03-0ed7c04b7c17442593e68ef8b861ea7c/final-capital.json) |
| Confirmed graceful process exit | FAIL | The trial snapshot showed STOPPED before the operator emergency latch was persisted at `19:43:32.746Z`. The latch caused both launcher exits to return code 1 with the emergency-stop error, so the launcher did not confirm a graceful close. Both processes exited. Port 5173 and the SQLite writer marker were released, and the SQLite database remained. [Trial close](../tmp/paper-03-0ed7c04b7c17442593e68ef8b861ea7c/trial-close.txt) · [Reopen close](../tmp/paper-03-0ed7c04b7c17442593e68ef8b861ea7c/reopen-close.txt) |
| Reopen with automation off | PASS | The same database retained the operator latch. Start was blocked, automation was disabled, and no feeds opened. Balances, trades, cycle outcomes, allocations, reservations and the finalized report matched. No latch reset or recovery mutation was issued. [Reopened monitor](../tmp/paper-03-0ed7c04b7c17442593e68ef8b861ea7c/reopened-monitor.json) · [Reopened portfolio](../tmp/paper-03-0ed7c04b7c17442593e68ef8b861ea7c/reopened-portfolio.json) · [Reopened capital](../tmp/paper-03-0ed7c04b7c17442593e68ef8b861ea7c/reopened-capital.json) |
| Timed Stop and real-market execution gates | NOT OBSERVED | The session ended before the 90-second deadline and recorded `timedOut=false`. No eligible candidate, delayed recheck, guarded admission, fill, fee, slippage outcome, or unresolved reservation occurred. The one-submission setting was verified at launch. The session establishes no market-driven profitability. |

Commands followed the [operator runbook](PAPER_03_OPERATOR_RUN.md), with Windows host counters sampled about once per second and the scoped status endpoint about every two seconds, in addition to the dashboard. Both launcher sessions were closed with Enter after copying their API replies. No tests, typechecks, retries, private exchange calls or live orders were run. OPS-02 remains pending.

## PAPER-03 post-trial investigation

Reviewed the first trial on the working tree based on `0bdf5ba`. The operator reported no significant PC slowdown. Read the trial SQLite file with `mode=ro&immutable=1`. All 15 evidence file hashes matched before and after the read. The session row retains `stopConfirmed=true`, zero settled cycles and zero USDT net. The current `runtime_state` row retains `ERROR`, `shutdown_reason=operator`, and `shutdown_confirmed=0`. There are zero execution cycles and zero active reservations.

| Question | Verified finding |
| --- | --- |
| Why the 25.211 s session ended early | The deadline from the accepted Start was `2026-12-20T19:44:09.668Z`. The session recorder ended observation at `19:43:04.879Z` and the `19:43:06.388Z` sample was STOPPED. `timedOut=false`, the sampler recorded no Stop request, and the final snapshot had no startup error, shutdown error or latch. The runtime followed its ordinary Stop path and canceled the timer 64.789 s before expiry. A dashboard **Stop → Confirm stop** is consistent with the trace. The trial kept no HTTP command or click log, so the exact caller and reason for issuing Stop remain unknown. The time from entering RUNNING was 24.582 s. [Trace](../tmp/paper-03-0ed7c04b7c17442593e68ef8b861ea7c/observations.json) · [Runtime](../apps/market-engine/src/runtime/market-engine-runtime.ts) |
| Why the emergency latch appeared later | SQLite records the explicit `operator` trigger at `19:43:32.746Z`, 27.867 s after the recorded session end. The explicit Emergency stop action has its own POST route and remains available while STOPPED. The timer invokes ordinary Stop, and a drain deadline uses the separate `drain-timeout` trigger. The durable record identifies the command path. The person, UI gesture and intent are unavailable in the saved evidence. [API controls](../apps/market-engine/src/api/app.ts) · [Dashboard controls](../apps/dashboard/src/components/shell.tsx) · [Reopen](../tmp/paper-03-0ed7c04b7c17442593e68ef8b861ea7c/reopened-monitor.json) |
| Why both exits returned 1 | Enter requested process shutdown after the latch was active. The runtime reported `ERROR` with the operator-latch reason on both exits. Shutdown still closes the listener, database and checkout guard. Exit 0 and the normal close confirmation require a successful STOPPED result and completed cleanup. The observed nonzero result is the expected fail-closed behavior for an active latch. The exit logs identify the runtime status as the failure, and the listener and writer marker were released. [Shutdown code](../apps/market-engine/src/api/server-shutdown.ts) · [Trial close](../tmp/paper-03-0ed7c04b7c17442593e68ef8b861ea7c/trial-close.txt) · [Reopen close](../tmp/paper-03-0ed7c04b7c17442593e68ef8b861ea7c/reopen-close.txt) |
| Why only one paired-fresh sample appeared | At the first RUNNING sample both sockets were connecting. Bybit was connected and fresh in the remaining 11 samples. Binance was unavailable in the first 11 samples, with a logged 20 s handshake timeout followed by the normal 2 s reconnect delay. Its first sampled fresh book was at `19:43:04.361Z`, when Binance was 89 ms old and Bybit was 7 ms old. Observation ended 0.518 s later. The 2,000 ms age limit was satisfied by both books in that sample. Binance connectivity consumed most of the short window, and sampled evidence cannot establish continuous paired coverage or the cause of the initial handshake stall. [Trace](../tmp/paper-03-0ed7c04b7c17442593e68ef8b861ea7c/observations.json) · [Binance adapter](../apps/market-engine/src/adapters/binance/binance-orderbook-client.ts) |

The evidence establishes an early ordinary Stop, a later explicit emergency command and the expected latched shutdown. The focused fixtures reproduced the intended timer, emergency handling, shutdown exit and reconnect behavior. No implementation defect was reproduced. Only the documentation and operator procedure changed.

| Check | Result |
| --- | --- |
| `pnpm --filter @arbix/market-engine exec vitest run src/runtime/market-engine-runtime.test.ts src/api/server-shutdown.test.ts src/adapters/orderbook-adapter-shutdown.test.ts --testNamePattern 'PAPER-03 uses only\|PAPER-03 includes stalled discovery\|escalates an API graceful stop\|non-zero exit code for failed runtime shutdown\|returns zero only when\|bounds a stalled Binance handshake' --pool=threads --maxWorkers=1 --no-file-parallelism` | Six passed. Tests used fake discovery and sockets, an injected control request with no listener, and shutdown callbacks. |
| PowerShell runbook syntax and `git diff --check` | Passed without executing the runbook commands. |

The procedure is ready for another separately approved bounded trial using a fresh isolated ledger. The original database and its latch remain evidence. A future routine run can observe the deadline under safe conditions and record any intervening control action with its UTC time and reason. Public 90-second Stop, sustained paired coverage, delayed recheck and market-driven settlement remain open. PAPER-03 acceptance and OPS-02 remain pending.

## PAPER-03 second supervised public trial

**Timed lifecycle passed. Real-market execution acceptance remains pending.** The operator performed one dashboard Start on clean `46a1566` on December 21 local time. Both launcher sessions reused the existing verified dashboard prebuild. The file-backed trial ledger was new, and all 15 files from the first trial, including its latched database, matched their pretrial SHA-256 hashes afterward. [Evidence summary](../tmp/paper-03-df78830ff0a2487d8cb271ee79cf2dd6/summary.json) · [Operator runbook](PAPER_03_OPERATOR_RUN.md)

| Check | Result | Observed evidence |
| --- | --- | --- |
| Isolated launch and controls | PASS | Preflight returned STOPPED, idle after explicit automation opt-in, paper-only, `executionReady=false`, no open adapters, and no active or unresolved cycles. SQLite was file-backed. The active limit was 40 USDT, 20 USDT per venue, within the USD 50 hard cap. The profile reported a 90 s window and one guarded submission. The Binance public mark was 46918 USDT/BTC. The initial paper balances were 20 Binance USDT and 0.00038364 Bybit BTC. [Preflight monitor](../tmp/paper-03-df78830ff0a2487d8cb271ee79cf2dd6/preflight-monitor.json) · [Initial portfolio](../tmp/paper-03-df78830ff0a2487d8cb271ee79cf2dd6/preflight-portfolio.json) |
| Paired market data and scanner | PASS | Binance and Bybit both synchronized on their first connections in the launcher log. The two BTC/USDT books were connected and fresh in all 41 RUNNING snapshots. First paired freshness was sampled 2.128 s after accepted Start, and the last paired sample was 1.452 s before the recorded end. The selected size was 0.00031 BTC. Of 42 distinct sampled discovery observations, one recorded two disconnected directions and 41 recorded 82 non-profitable direction evaluations in total. These are sampled observations of repeated directions. No positive candidate was recorded. [Trace](../tmp/paper-03-df78830ff0a2487d8cb271ee79cf2dd6/observations.json) · [Feed log](../tmp/paper-03-df78830ff0a2487d8cb271ee79cf2dd6/trial-launch-and-feeds.txt) |
| Resource protection | PASS for the sampled interval | Ninety host samples during the timed window measured 8.79% mean CPU, 18.09% peak CPU, and 2.63 GiB minimum available RAM. Peak sampled API RSS while RUNNING was 107.14 MiB. The sampler made no Stop request and recorded zero failed status reads. [Trace](../tmp/paper-03-df78830ff0a2487d8cb271ee79cf2dd6/observations.json) |
| Automatic Stop and teardown | PASS | Accepted Start was `2026-12-20T19:56:43.485Z` and the timer deadline was `19:58:13.485Z`. The session ended at `19:58:13.491Z`, 90.006 s after Start. The first STOPPED snapshot was at `19:58:15.039Z`. The final status showed `timedOut=true`, `stopConfirmed=true`, zero configured adapters and no emergency latch. The launcher confirmed API and SQLite closure and exited 0. [Final monitor](../tmp/paper-03-df78830ff0a2487d8cb271ee79cf2dd6/final-monitor.json) · [Trial exit](../tmp/paper-03-df78830ff0a2487d8cb271ee79cf2dd6/trial-close.txt) |
| Flat ledger and automation-off reopen | PASS | The run recorded zero submissions, cycles, fees, reservations, and exposure. Balances were unchanged. The finalized report showed 0 settled cycles and 0 USDT net P&L. Reopen remained STOPPED with automation disabled and zero configured adapters. Balances, trades, execution outcomes, allocations, reservations and the report matched the final snapshots. The reopen launcher confirmed closure and exited 0. After close, port 5173 and the SQLite writer marker were released. An immutable SQLite read confirmed the durable STOPPED marker and `shutdown_confirmed=1`. [Final capital](../tmp/paper-03-df78830ff0a2487d8cb271ee79cf2dd6/final-capital.json) · [Reopened monitor](../tmp/paper-03-df78830ff0a2487d8cb271ee79cf2dd6/reopened-monitor.json) · [Reopen exit](../tmp/paper-03-df78830ff0a2487d8cb271ee79cf2dd6/reopen-close.txt) |
| Trial checks | FAIL | None observed. |
| Market-driven execution and fault recovery | NOT OBSERVED | The public data generated no qualifying candidate. Delayed recheck, executor admission, fills, execution fees and slippage, nonzero settlement and recovery of unresolved reservations remain unobserved. This clean reopen verifies flat-state persistence. Interrupted-run recovery retains its earlier evidence. |

Followed the approved runbook with one public reference lookup, a foreground prebuilt launch and one automation-off reopen. Host counters were sampled about once per second and the read-only status projection about every two seconds. No test suites, typechecks, builds, trial retries, private exchange calls or live orders were run. PAPER-03 acceptance and OPS-02 remain pending.

## PAPER-03 single-pair selection

Deterministic verification on the worktree based on `c16c035`. BTC/USDT remains the default with its original mark variable. ETH/USDT requires explicit selection and its matching ETH mark. Fixtures covered invalid and multiple pair choices, wrong or missing marks, rejection of a different pair when reopening an established ledger, one symbol and exactly two approved venue adapters, actual wallet and allocation checks, legal shared sizing, default-off automation, and the existing BTC one-submission and timed Stop behavior. The dashboard fixtures verified BTC and ETH labels, funded direction and actual allocations with a single scoped read.

| Command | Result |
| --- | --- |
| `pnpm --filter @arbix/market-engine exec vitest run src/api/server-runtime.test.ts src/api/local-dashboard.test.ts src/runtime/market-engine-runtime.test.ts --testNamePattern 'PAPER-03\|environment ceiling above USD 50' --pool=threads --maxWorkers=1 --no-file-parallelism` | 21 passed. ETH sizing used normalized catalogue fixtures and mocked adapters. Insufficient quote balance, base inventory or fee-inclusive allocations prevented both adapter starts. |
| `pnpm --filter @arbix/dashboard exec vitest run src/pages/PaperExecutionMonitor.test.tsx --pool=threads --maxWorkers=1 --no-file-parallelism` | Two passed using mocked API responses. |
| `pnpm --filter @arbix/market-engine typecheck` and `pnpm --filter @arbix/dashboard typecheck` | Both passed sequentially. The engine check initially flagged the inferred pair selection type. The explicit return type preserves the validated union. |
| PowerShell runbook parser and `git diff --check` | Passed. All six PowerShell examples were parsed without execution. |

The prebuilt artifact tests used a simulated Vite command. No real dashboard build, listener, exchange access or trial was started. ETH venue rules, funded size at the actual reference and executable books, feed behavior, candidate admission and settled market-driven outcomes remain unverified. The prior BTC public lifecycle evidence remains available. PAPER-03 execution acceptance and OPS-02 remain pending. [Operator runbook](PAPER_03_OPERATOR_RUN.md) · [BTC trial](TESTING_AND_ACCEPTANCE.md#paper-03-second-supervised-public-trial)

## PAPER-03 supervised ETH/USDT public trial

**ETH rule sizing, sampled feed operation and timed lifecycle passed. Execution acceptance remains pending.** On clean `bd52761` on December 21 local time, the operator performed one dashboard Start on a fresh isolated file-backed ledger. The updated dashboard was prepared once and verified before launch. Both launcher sessions used the same prebuild. All 15 first-trial and 17 second-trial BTC evidence files matched their pretrial SHA-256 hashes afterward, including both ledgers and the first trial's latch. [Summary](../tmp/paper-03-eth-91520bf785c047abbfa2e29098a25fee/summary.json) · [Build log](../tmp/paper-03-eth-91520bf785c047abbfa2e29098a25fee/dashboard-build.txt)

| Check | Result | Observed evidence |
| --- | --- | --- |
| Isolated launch and limits | PASS | Preflight reported STOPPED, paper-only, a file-backed ledger, automation idle after explicit opt-in, zero adapters and no existing exposure. The fixed ETH/USDT profile reported a 90 s window, one guarded submission and a 40 USDT active limit within the USD 50 hard cap. Both venue allocations were 20 USDT. The baseline held 20 Binance USDT and 0.01157139 Bybit ETH for the Binance-buy/Bybit-sell direction. [Preflight](../tmp/paper-03-eth-91520bf785c047abbfa2e29098a25fee/preflight-monitor.json) · [Initial portfolio](../tmp/paper-03-eth-91520bf785c047abbfa2e29098a25fee/preflight-portfolio.json) |
| Current rules and funded size | PASS | The public ETHUSDT reference mark was 1555.56 USDT. The engine's selected market projection contained only Binance and Bybit ETH/USDT. Both venues reported a 5 USDT minimum notional. Quantity steps were 0.0001 ETH at Binance and 0.00001 ETH at Bybit. The shared grid was 0.0001 ETH. The 15 USDT target rounded down to 0.0096 ETH, worth 14.933376 USDT at the reference. With the configured estimated 10 bps fees, the reference requirement was 14.948309376 USDT per venue and 29.896618752 USDT paired. Both allocations and the funded direction's starting inventory covered that sizing. The final normalized rules matched the startup snapshot. [Market rules](../tmp/paper-03-eth-91520bf785c047abbfa2e29098a25fee/startup-market-rules.json) · [Sizing check](../tmp/paper-03-eth-91520bf785c047abbfa2e29098a25fee/sizing-check.json) |
| Feed and scanner | PASS | Both ETH/USDT feeds synchronized on their first connections. Both books were fresh in 39/39 RUNNING snapshots, with first paired freshness sampled 2.334 s after accepted Start. The trace retained 40 distinct discovery samples, one with two disconnected directions and 39 with 78 non-profitable direction evaluations in total. These were repeated observations of the two directions. No qualifying candidate was recorded. [Feed log](../tmp/paper-03-eth-91520bf785c047abbfa2e29098a25fee/trial-launch-and-feeds.txt) · [Trace](../tmp/paper-03-eth-91520bf785c047abbfa2e29098a25fee/observations.json) |
| Resource protection | PASS for the sampled interval | Ninety host samples measured mean CPU 11.96%, peak CPU 30.01%, and minimum available RAM 2.45 GiB. Peak sampled API RSS while RUNNING was 116.89 MiB. No resource-triggered Stop request occurred and all scoped status reads succeeded. [Trace](../tmp/paper-03-eth-91520bf785c047abbfa2e29098a25fee/observations.json) |
| Automatic Stop and launcher close | PASS | Accepted Start was `2026-12-20T20:17:12.815Z`. The deadline was `20:18:42.815Z`, and the session ended at `20:18:42.816Z`, 90.001 s after Start. Final status reported `timedOut=true`, `stopConfirmed=true`, zero adapters and zero unresolved executions. The launcher confirmed API and SQLite closure and exited 0. [Final monitor](../tmp/paper-03-eth-91520bf785c047abbfa2e29098a25fee/final-monitor.json) · [Trial exit](../tmp/paper-03-eth-91520bf785c047abbfa2e29098a25fee/trial-close.txt) |
| Flat ledger and automation-off reopen | PASS | The same ETH ledger reopened STOPPED with its original mark, automation disabled and no feeds. Both venue balances, trades, allocations, reservations, execution outcomes and the finalized report matched. An immutable SQLite read confirmed no cycles, legs, wallet movements, active holds or fee entries, and a durable STOPPED marker with `shutdown_confirmed=1`. Settled P&L was 0 USDT across zero cycles. The reopen exited 0 with confirmed closure. Port 5173, the SQLite writer marker and sidecars were absent after close. [Reopened monitor](../tmp/paper-03-eth-91520bf785c047abbfa2e29098a25fee/reopened-monitor.json) · [Reopen exit](../tmp/paper-03-eth-91520bf785c047abbfa2e29098a25fee/reopen-close.txt) |

**FAIL** · None observed in the checks performed.

**NOT OBSERVED** · Qualifying candidate, delayed recheck, guarded submission, either execution leg, execution fees or slippage, settlement of a filled cycle, or unresolved-exposure recovery. The fee-inclusive sizing check used an estimate at the reference mark.

The approved run used the existing prebuild and launcher commands, the public ETH ticker once, the existing control and status projections, and the lightweight sampler. No test or typecheck reruns, automatic trial retries, private exchange APIs or live orders were used. PAPER-03 execution acceptance and OPS-02 remain pending.

## PAPER-03 scoped metadata Start response

On the worktree based on `465b13f`, reproduced `Unexpected okx market metadata status response shape.` with successful two-venue Start response fixtures for BTC and ETH. The dashboard decoded the full lifecycle response and required a metadata row for every core venue. PAPER-03 already limited discovery, refresh and metadata projection to Binance and Bybit before ETH selection was added. The earlier ETH feed log and scoped status trace show the engine reached RUNNING with both ETH feeds and completed timed Stop. The scoped monitor excludes the full market metadata section, and the saved receipts lack the raw browser Start response. The legacy `okx: 0` discovery count records zero enrolled OKX markets. [ETH feed log](../tmp/paper-03-eth-91520bf785c047abbfa2e29098a25fee/trial-launch-and-feeds.txt) · [ETH trace](../tmp/paper-03-eth-91520bf785c047abbfa2e29098a25fee/observations.json)

Full status now declares `markets.metadata.configuredVenues`. The dashboard validates every declared venue and rejects malformed rows and inconsistent scopes. The legacy decoder still requires all three core rows when no scope is declared. Discovery and rule admission remain unchanged. [Runtime status](../apps/market-engine/src/runtime/market-engine-runtime.ts) · [Dashboard decoder](../apps/dashboard/src/api.ts)

| Command | Result |
| --- | --- |
| `pnpm --filter @arbix/dashboard exec vitest run src/api.test.ts --testNamePattern 'decodes a PAPER-03 metadata scope' --pool=threads --maxWorkers=1 --no-file-parallelism` | Before the fix, both fixtures failed with the reported OKX error. |
| `pnpm --filter @arbix/market-engine exec vitest run src/runtime/market-engine-runtime.test.ts src/market/market-discovery.test.ts --testNamePattern 'PAPER-03 (uses only\|enrolls only\|blocks Start\|discovery excludes)' --pool=threads --maxWorkers=1 --no-file-parallelism` | Five passed. The mocked catalogue transport skipped an OKX endpoint configured to fail. The injected ETH Start returned HTTP 200 with the Binance–Bybit scope. Malformed Binance and Bybit rules each returned HTTP 409 before any adapter started, with zero cycles and reservations. The BTC timing and one-submission fixture passed. |
| `pnpm --filter @arbix/dashboard exec vitest run src/api.test.ts --testNamePattern 'PAPER-03 metadata scope\|within the PAPER-03 venue scope\|inconsistent configured market metadata\|strict OKX metadata\|decodes the actual engine API' --pool=threads --maxWorkers=1 --no-file-parallelism` | Six passed, including both scoped Start responses, strict required-venue decoding and the ordinary OKX contract. |
| `pnpm --filter @arbix/dashboard typecheck` | Passed. |

Verification used mocks and in-process HTTP injection without a listener. No trial rerun, dashboard build or public requests were made. The prior ledger and evidence were preserved. Before another operator-approved ETH trial, prepare the verified dashboard once from the corrected checkout. PAPER-03 execution acceptance and OPS-02 remain pending.

## Paper Execution Market Economics

Deterministic verification on the worktree based on `7bd119e`. The scoped API returned the same scan's best bid and ask, top-of-book spread, depth-priced amounts, gross profit, both configured fee estimates, signed net, fee-only break-even and signed gap to the 0.01 USDT default net floor. Fixtures exercised funded and unfunded directions, active holds and unavailable wallet data. Quotes expired against the original source book timestamps even after newer books arrived. An unavailable evaluation cleared its directional quote, and Stop retained the best funded estimate until Start reset it. Repeated scoped reads caused no extra depth reads. SQLite `total_changes()` stayed constant through the sampled scan and reads, with zero admissions, cycles and reservations.

| Command | Result |
| --- | --- |
| `pnpm --filter @arbix/market-engine exec vitest run src/runtime/market-engine-runtime.test.ts src/arbitrage/arbitrage-scanner.test.ts src/portfolio/capital-allocation-manager.test.ts --testNamePattern 'Market Economics\|read-only quote funding\|observes validated negative\|PAPER-03 uses only\|enforces the global capital cap' --pool=threads --maxWorkers=1 --no-file-parallelism` | Six passed. The initial run caught a fixture asserting expiry from its evaluation clock. The corrected assertion uses the source book timestamp. |
| `pnpm --filter @arbix/dashboard exec vitest run src/pages/PaperExecutionMonitor.test.tsx --pool=threads --maxWorkers=1 --no-file-parallelism` | Two passed. BTC and ETH responses rendered fresh or stale quotes, unavailable values and the best funded estimate alongside the separate settled result, with one scoped read each. |
| `pnpm --filter @arbix/market-engine typecheck` and `pnpm --filter @arbix/dashboard typecheck` | Both passed sequentially. |

The check used fixture books, injected HTTP and a temporary ledger. No public feed, dashboard build or new market trial ran. The earlier sessions did not record this projection. Real-market economics for the new view and market-driven execution acceptance are unobserved. PAPER-03 execution acceptance and OPS-02 remain pending. [Operator runbook](PAPER_03_OPERATOR_RUN.md)

## Strict read-only preview

The earlier preview evidence recorded two RUNNING sessions of 19.435 s and 73.459 s. The second recorded five diagnostic scans. Both stopped with zero executions or reservations. The launcher transcript recorded a clean exit. The source of either Start remains unknown. [Previous preview transcript](../tmp/market-economics-preview-dfaa9a9c155c4ee3b0b29a0aff6887e8/launcher.log)

Deterministic verification on the worktree based on `14b6493` used in-process HTTP, mocked exchange transport and adapter methods, temporary SQLite, and a simulated Vite build. Preview reported STOPPED and automation disabled even when the environment tried to opt into PAPER-01. Direct Start returned HTTP 409 with an explicit reason. Discovery, all adapter starts and coordinator start had zero calls. Stop, durable Emergency stop and explicit reset passed, and Start remained blocked after reset. Regular Start and the existing bounded PAPER-03 behavior passed their separate fixtures.

| Command | Result |
| --- | --- |
| `pnpm --filter @arbix/market-engine exec vitest run src/api/local-operation.test.ts src/api/local-dashboard.test.ts src/api/server-runtime.test.ts src/runtime/market-engine-runtime.test.ts --testNamePattern 'read-only preview\|idle until explicit Start\|local PAPER-03 dashboard artifacts\|PAPER-03 prepares only\|PAPER-03 uses only' --pool=threads --maxWorkers=1 --no-file-parallelism` | Nine passed. Includes preview configuration, verified artifact reuse and refusal to build when a preview artifact is missing or stale. |
| `pnpm --filter @arbix/dashboard exec vitest run src/pages/PaperExecutionMonitor.test.tsx src/components/shell.test.tsx --testNamePattern 'read-only preview\|reads one scoped status snapshot\|refreshes the shared snapshot after Start' --pool=threads --maxWorkers=1 --no-file-parallelism` | Four passed. The scoped response displayed the preview indicator, disabled Start, kept Emergency stop available and issued only the existing status read. Ordinary dashboard Start passed. |
| `pnpm --filter @arbix/market-engine typecheck` and `pnpm --filter @arbix/dashboard typecheck` | Both passed sequentially. |
| PowerShell runbook parser and `git diff --check` | Passed. All seven PowerShell examples were parsed without execution. |

The updated dashboard still needs its separately prepared prebuild for a manual preview. No API listener, dashboard build, public feed, trade or market trial ran for this change. The caller of the previous Start requests remains unknown. PAPER-03 execution acceptance and OPS-02 remain pending. [Preview runbook](PAPER_03_OPERATOR_RUN.md#preview-the-dashboard-with-feeds-off)

## PAPER-03 BTC/USDT Market Economics trial

**PASS for sampled Market Economics telemetry and timed lifecycle.** One approved real-market paper trial ran on clean `eaeefe2` on 2026-12-21. The preview process, checkout guard, writer marker and port were released before launch. The operator was prompted to confirm the STOPPED dashboard and use Start once. The runtime recorded one accepted Start at `07:37:33.197Z`. The observer sent no Start request. The verified prebuild was reused by both launches, and all 57 prior evidence files matched their pretrial hashes. [Summary](../tmp/paper-03-economics-ed3a16b8e3914ccba2130c188d320382/summary.json) · [Preflight](../tmp/paper-03-economics-ed3a16b8e3914ccba2130c188d320382/preflight-monitor.json)

| Check | Result | Observed evidence |
| --- | --- | --- |
| Scope, sizing and allocation | PASS | The Binance public reference was 46047.29 USDT/BTC. The fresh ledger showed 20 USDT on Binance and 0.0003909 BTC on Bybit, with an active ceiling of 40 USDT and 20 USDT allocated per venue within the USD 50 hard cap. BTC/USDT was the only enrolled pair, with Binance and Bybit only. Both venues reported a 5 USDT minimum notional. The shared grid was 0.00001 BTC and the selected quantity was 0.00032 BTC. Its reference cost was 14.7351328 USDT and the fee-inclusive paired amount at that mark was 29.4997358656 USDT. The trial allowed one guarded submission. [Portfolio](../tmp/paper-03-economics-ed3a16b8e3914ccba2130c188d320382/preflight-portfolio.json) · [Venue rules](../tmp/paper-03-economics-ed3a16b8e3914ccba2130c188d320382/market-rules.json) |
| Directional telemetry and freshness | PASS for sampled quotes | Both directions were unavailable in the first 24 of 45 RUNNING snapshots. Binance timed out twice at handshake, then synchronized. The first paired-fresh sample was 49.437 s after accepted Start. Both quotes were fresh in the remaining 21 snapshots. At Stop the latest quotes were marked stale and the session best was retained. All 42 sampled directional valuations matched the reported top-of-book spread, depth gross, both configured fee estimates, signed net, fee-only break-even, and signed gap to the 0.01 USDT net floor. The Binance-buy direction was funded in all 21 quotes and the reverse was unfunded in all 21. [Scoped trace](../tmp/paper-03-economics-ed3a16b8e3914ccba2130c188d320382/observations.jsonl) · [Final view](../tmp/paper-03-economics-ed3a16b8e3914ccba2130c188d320382/final-monitor.json) |
| Resource protection | PASS for sampled interval | Ninety host samples recorded 10.42% mean CPU, 46.47% peak CPU and 5.14 GiB minimum available RAM. Peak sampled API RSS while RUNNING was 113.73 MiB. There were zero observer read errors and no safety-triggered Stop. [Resource trace](../tmp/paper-03-economics-ed3a16b8e3914ccba2130c188d320382/observations.jsonl) |
| Timed Stop and clean reopen | PASS | Natural Stop finalized at `07:39:03.212Z`, 90.015 s after accepted Start. The API confirmed `timedOut=true`, `stopConfirmed=true`, and zero adapters, active cycles or unresolved cycles. Both launcher exits were 0. The same ledger reopened STOPPED with automation off, zero adapters, no latch and economics unavailable. Portfolio, capital, execution evidence and the finalized report matched. The ledger had zero executions, legs, trades, wallet movements and reservations, with 0 USDT settled net across zero cycles. The final close released port 5173 and the checkout and SQLite writer locks. [Close evidence](../tmp/paper-03-economics-ed3a16b8e3914ccba2130c188d320382/close-and-feed-evidence.json) · [Reopened view](../tmp/paper-03-economics-ed3a16b8e3914ccba2130c188d320382/reopened-monitor.json) |

The best funded quote retained by the runtime and the best sampled quote of the reverse direction are below. Monetary figures are in USDT. Both used 0.00032 BTC and a fee-only break-even spread of 20.0200 bps.

| Direction and funding | Evaluation UTC | Top-of-book spread | Depth buy cost / sell proceeds | Gross | Buy fee / sell fee | Net | Gap to 0.01 net |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Binance buy, Bybit sell · funded | `07:39:02.512Z` | +0.4496 bps | 14.7339296 / 14.734592 | +0.0006624 | 0.0147339296 / 0.014734592 | −0.0288061216 | 0.0388061216 |
| Bybit buy, Binance sell · unfunded | `07:38:32.348Z` | +1.1291 bps | 14.737536 / 14.7392 | +0.001664 | 0.014737536 / 0.0147392 | −0.027812736 | 0.037812736 |

**FAIL** · No telemetry, resource or shutdown check failed. Two Binance handshakes timed out, leaving paired-fresh coverage at 21/45 sampled RUNNING snapshots.

**NOT OBSERVED** · A qualifying candidate, delayed recheck, guarded submission, fill, execution fee, filled settlement or unresolved-exposure recovery. Forty-four distinct sampled scanner observations reported 46 disconnected and 42 non-profitable direction rejections, with no positive candidates or submissions. This trial measured estimates and flat-ledger persistence. PAPER-03 execution acceptance and OPS-02 remain pending.

Used the existing prebuild verifier, one public Binance ticker lookup, `Start-Arbix.ps1` with explicit automation opt-in, and one automation-off reopen. The isolated `observe.py` sampled Windows host counters about once per second and the scoped status about every two seconds. A separate offline reconciliation compared saved status and immutable SQLite data. No build, test suite, repeated trial or private API call ran. [Observer](../tmp/paper-03-economics-ed3a16b8e3914ccba2130c188d320382/observe.py) · [Reconciliation](../tmp/paper-03-economics-ed3a16b8e3914ccba2130c188d320382/summarize.py)

## PAPER-03 ETH/USDT Market Economics trial

**PASS for sampled Market Economics telemetry, the timed lifecycle and flat-ledger recovery.** One approved real-market paper trial ran on clean `ed47912` on 2026-12-21. The operator used Dashboard Start and confirmed both connections. The server accepted Start at `07:46:56.553Z`. The existing verified prebuild was used for the trial and the automation-off reopen. All 79 prior BTC, ETH and preview evidence files matched before and after. [Summary](../tmp/paper-03-eth-economics-f5ce8ffaa55a4f69a456f79886d22562/summary.json)

| Check | Result | Observed evidence |
| --- | --- | --- |
| Preflight sizing and funding | PASS | One public Binance ticker read supplied 1,522 USDT/ETH. Before operator Start, symbol-scoped Binance and Bybit spot rules were validated by the existing normalizers and sizing function. Both minimum notionals were 5 USDT. The common 0.0001 ETH grid selected 0.0098 ETH, worth 14.9156 USDT at the reference. At the configured fees, this required 14.9305156 USDT per venue and 29.8610312 USDT paired. The isolated ledger held 20 Binance USDT and 0.01182654 Bybit ETH, with 20 USDT per venue and a 40 USDT active limit within the USD 50 hard cap. The trial enrolled only ETH/USDT on Binance and Bybit. It matched the preflight rules and size, and allowed one guarded submission. [Preflight calculation](../tmp/paper-03-eth-economics-f5ce8ffaa55a4f69a456f79886d22562/preflight-sizing.json) · [Preflight ledger](../tmp/paper-03-eth-economics-f5ce8ffaa55a4f69a456f79886d22562/preflight-portfolio.json) · [Enrolled rules](../tmp/paper-03-eth-economics-f5ce8ffaa55a4f69a456f79886d22562/market-rules.json) |
| Directional economics and freshness | PASS for sampled quotes | Both directions were unavailable in 11 of 44 RUNNING snapshots while the books synchronized. The first paired-fresh sample arrived at `07:47:20.957Z`, 24.404 s after accepted Start. Both quotes were fresh in the other 33 snapshots. All 66 sampled directional quotes and the retained session best reconciled. The Binance-buy direction was funded in every sampled quote and the reverse was unfunded. Both final directional quotes were marked stale after Stop. [Trace](../tmp/paper-03-eth-economics-f5ce8ffaa55a4f69a456f79886d22562/observations.jsonl) · [Best quote check](../tmp/paper-03-eth-economics-f5ce8ffaa55a4f69a456f79886d22562/best-funded-quote-check.json) · [Final view](../tmp/paper-03-eth-economics-f5ce8ffaa55a4f69a456f79886d22562/final-monitor.json) |
| Resource safeguards | PASS for sampled interval | Ninety host samples recorded 11.49% mean CPU, 38.05% peak CPU, 4.45 GiB minimum available RAM and 113.39 MiB peak sampled API RSS while RUNNING. No safeguard requested Stop and none of the observer reads failed. [Resource trace](../tmp/paper-03-eth-economics-f5ce8ffaa55a4f69a456f79886d22562/observations.jsonl) |
| Timed Stop and recovery | PASS | The timer finalized Stop at `07:48:26.560Z`, 90.007 s after accepted Start. Zero adapters, active cycles or unresolved cycles remained. Both launchers confirmed closure and exited 0. Reopen stayed STOPPED with automation off, the same ETH reference, no latch and quotes unavailable. Balances, holds, executions and the finalized report matched. Immutable SQLite confirmed zero cycles, legs, trades, wallet movements and reservations, with a confirmed STOPPED marker. Settled net was 0 USDT across zero cycles. Port 5173, the checkout lock and the SQLite writer marker and sidecars were released. [Close and synchronization evidence](../tmp/paper-03-eth-economics-f5ce8ffaa55a4f69a456f79886d22562/close-and-feed-evidence.json) · [Reopened view](../tmp/paper-03-eth-economics-f5ce8ffaa55a4f69a456f79886d22562/reopened-monitor.json) |

The table shows the runtime's best funded quote and the reverse direction's best sampled quote. Monetary values are USDT. Both used 0.0098 ETH and a fee-only break-even spread of 20.0200 bps.

| Direction and funding | Evaluation UTC | Gross spread | Depth buy cost / sell proceeds | Gross | Buy fee / sell fee | Signed net | Gap to 0.01 net |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Binance buy, Bybit sell · funded | `07:47:55.604Z` | +1.4451 bps | 14.919128 / 14.921284 | +0.002156 | 0.014919128 / 0.014921284 | −0.027684412 | 0.037684412 |
| Bybit buy, Binance sell · unfunded | `07:47:20.391Z` | −0.3943 bps | 14.912562 / 14.911974 | −0.000588 | 0.014912562 / 0.014911974 | −0.030412536 | 0.040412536 |

**FAIL** · The initial Binance WebSocket handshake timed out. The existing reconnect synchronized within the trial. The launcher log recorded both synchronization events. [Launcher log](../tmp/paper-03-eth-economics-f5ce8ffaa55a4f69a456f79886d22562/trial-launcher.log)

**NOT OBSERVED** · A qualifying candidate, delayed recheck, guarded submission, fill, execution fee, filled settlement or unresolved-exposure recovery. The trace sampled 44 distinct scanner observations with 22 disconnected and 66 non-profitable direction rejections. No positive candidate or submission occurred. PAPER-03 execution acceptance and OPS-02 remain pending.

Used the existing prebuild verifier, public ETH ticker and venue rule responses, `check-sizing.mjs` to replay the saved rules into the normalizers, and `Start-Arbix.ps1` for the operator-started trial and stopped reopen. The existing lightweight observer sampled host counters about once per second and the scoped status about every two seconds. No build, test suite, trial retry or private exchange request ran. [Sizing verifier](../tmp/paper-03-eth-economics-f5ce8ffaa55a4f69a456f79886d22562/check-sizing.mjs) · [Observer](../tmp/paper-03-eth-economics-f5ce8ffaa55a4f69a456f79886d22562/observe.py) · [Reconciliation](../tmp/paper-03-eth-economics-f5ce8ffaa55a4f69a456f79886d22562/summarize.py)

## Multi-exchange Phase 1 bidirectional paper selection

Deterministic verification on the worktree based on `983aea0`. Fixtures settled each direction independently and exercised both funded directions, reverse-only sizing, missing inventory, an active wallet hold introduced during the delay, fee-inclusive capital and wallet checks, unavailable funding evidence, risk denials and the exact 0.01 USDT floor. Separate valid fixture observations tested highest eligible net and deterministic ties. Ranking produced zero reservations or SQLite writes. The existing timed Stop, one-submission and deduplication checks passed. Partial and failed legs retained their holds across an isolated reopen. These checks used mocked adapters, fake clocks, and temporary ledgers.

| Command | Result |
| --- | --- |
| `pnpm --filter @arbix/market-engine exec vitest run src/runtime/market-engine-runtime.test.ts src/ops/paper-research-study.test.ts src/arbitrage/arbitrage-scanner.test.ts src/risk/risk-manager.test.ts src/portfolio/paper-trade-executor.test.ts --testNamePattern 'Phase 1\|PAPER-03 uses only\|PAPER-03 refuses a legal\|PAPER-03 fails before connecting\|settles one fresh submitted\|parks on a\|rejects .* at the delayed recheck\|cancels submissions\|sizes all targets\|below exchange minimum notional\|depth is insufficient\|retains signed Market Economics\|resolution and release flags\|explicitly configured third-asset fee' --pool=threads --maxWorkers=1 --no-file-parallelism` | 37 passed across five files. 193 cases were outside the filter. |
| `pnpm --filter @arbix/market-engine typecheck` and `pnpm --filter @arbix/dashboard typecheck` | Both passed sequentially. |

The funding table is a Decimal calculation from the saved public rule grids and reference marks, using the configured 0.1% quote fee at both venues. Each venue needs the listed base quantity and reference buy cost plus fee. The combined value is a planning estimate for funding both directions, separate from the single-cycle exposure checks. The wallet still starts with the previously established one-direction baseline.

| Pair and quantity basis | Base per venue | Quote per venue | Combined seed value at reference |
| --- | ---: | ---: | ---: |
| BTC at 46,047.29 USDT · prior selected size | 0.00032 BTC | 14.7498679328 USDT | 58.9700014656 USDT |
| BTC · smallest legal at the saved reference | 0.00011 BTC | 5.0702671019 USDT | 20.2709380038 USDT |
| BTC · existing 10 USDT target rounded down | 0.00021 BTC | 9.6796008309 USDT | 38.6990634618 USDT |
| ETH at 1,522 USDT · prior selected size | 0.0098 ETH | 14.9305156 USDT | 59.6922312 USDT |
| ETH · smallest legal at the saved reference | 0.0033 ETH | 5.0276226 USDT | 20.1004452 USDT |
| ETH · existing 10 USDT target rounded down | 0.0065 ETH | 9.902893 USDT | 39.591786 USDT |

There was no application launch, dashboard build, public exchange request or real-market trial for Phase 1. The prior evidence remains separate. Market-driven candidate selection, submission and settlement are unverified. PAPER-03 execution acceptance and OPS-02 remain pending. [Operator runbook](PAPER_03_OPERATOR_RUN.md#interpret-bidirectional-funding)

## Multi-exchange Phase 2 scoped paper session

Verified offline on the worktree based on `13a3b8c`. BTC and ETH fixture sessions retain their original symbol and Binance–Bybit venue scope after configuration mutations. Initial discovery, rule refresh, subscriptions and scoped status use that scope. A successful catalogue response that omits the selected market withdraws its rules immediately. A failed venue refresh follows the existing rule expiry behavior. Production adapters opened exactly two fixture sockets, subscribed to one symbol each and closed both on Stop.

Both routes have independent book and quote freshness and funding at evaluation. Unavailable and expired quotes are labeled, and stale, wrong-symbol and unapproved-venue evaluations cannot qualify. The monitor retains two route slots and one best funded quote. The scoped status regression recorded zero additional scans and SQLite writes. The selected tests also cover strict preview Start rejection, both-direction admission, delayed invalidation with one pending recheck and the one-second deadline, the timed Stop and partial or failed execution recovery.

| Check | Result |
| --- | --- |
| Market engine focused serial tests | 29 passed, 118 skipped by the filter, across 7 files. |
| Dashboard focused serial tests | 6 passed, 19 skipped by the filter, across 2 files. |
| `pnpm --filter @arbix/market-engine typecheck` followed by `pnpm --filter @arbix/dashboard typecheck` | Both passed. |

```powershell
pnpm --filter @arbix/market-engine exec vitest run src/runtime/market-engine-runtime.test.ts src/runtime/paper-market-economics.test.ts src/market/market-discovery.test.ts src/adapters/orderbook-adapter-shutdown.test.ts src/api/local-operation.test.ts src/api/server-runtime.test.ts src/arbitrage/arbitrage-scanner.test.ts --testNamePattern 'Phase 2|PAPER-03 (uses only|enrolls only|discovery excludes|selects ETH|includes stalled discovery|blocks Start)|Phase 1 submits|Phase 1 rejects inventory held|rejects .* at the delayed recheck|parks on a|retains signed Market Economics|expires Market Economics|read-only preview rejects|observes validated negative' --pool=threads --maxWorkers=1 --no-file-parallelism
pnpm --filter @arbix/dashboard exec vitest run src/pages/PaperExecutionMonitor.test.tsx src/api.test.ts --testNamePattern 'read-only preview|reads one scoped status snapshot|PAPER-03 metadata|strict OKX metadata' --pool=threads --maxWorkers=1 --no-file-parallelism
```

No application launch, dashboard build, exchange requests or market trial ran. Previous public evidence predates Phase 2. Market-driven admission and settlement remain unverified. PAPER-03 execution acceptance and OPS-02 remain pending.

## Multi-exchange Phase 3 offline OKX

Verified on the worktree based on `07bbcb4` with in-process fixture discovery, local book frames, fake clocks and disposable file-backed ledgers. Each ordered route independently won against the other eligible directions on a shared 0.06 BTC fixture quantity. The delayed recheck saw newer fixture books, and each route completed one guarded submission. Ranking created zero reservations. The durable ledger recorded both simulated leg fees, 0.34776 USDT settled fixture net and a released hold on each run. A separate OKX partial buy retained its fee, balance and active hold after Stop and reopen. An explicit matched reconciliation committed settlement and released the hold while Start remained latched.

| Check | Result |
| --- | --- |
| OKX rules and fees | Passed for base minimum, lot and tick precision, supplied quote minimum, confirmed base- or quote-denominated size caps, suspended and malformed rules, explicit fee provenance, and stale rule evidence repeated at refresh. Missing rules or fees excluded OKX. |
| Selection and admission | Passed for all six directions, highest eligible fee-inclusive net, a better unfunded OKX route, stale books, insufficient depth, capital, risk and active wallet holds. The 0.01 USDT threshold and one-submission limit passed. |
| Scope and monitoring | Passed for fixture-only OKX admission, Gate.io diagnostic exclusion, the existing BTC and ETH launch scopes, preview Start protection, timed Stop, and an existing status read that adds no scanning or SQLite writes. The monitor rendered six route slots, funding, unavailable and stale states, OKX allocation, and separate settled P&L. |
| Focused engine checks | 50 passed and 108 outside the filter across nine files. Four of the same admission and recovery cases passed again after a test helper was narrowed to the three paper venue types. |
| Focused dashboard checks | 9 passed and 17 outside the filter across two files. |
| Typechecks | Both package typechecks passed sequentially. |

```powershell
pnpm --filter @arbix/market-engine exec vitest run src/market/okx-spot-rules.test.ts src/runtime/paper03-okx.test.ts src/runtime/market-engine-runtime.test.ts src/runtime/paper-market-economics.test.ts src/market/market-discovery.test.ts src/api/local-operation.test.ts src/api/server-runtime.test.ts src/arbitrage/arbitrage-scanner.test.ts src/adapters/gate/gate-orderbook-client.test.ts --testNamePattern 'Phase 3|Phase 2|keeps OKX minSz|PAPER-03 (uses only|enrolls only|discovery excludes|selects ETH|includes stalled discovery|blocks Start)|Phase 1 submits|Phase 1 rejects inventory held|rejects .* at the delayed recheck|parks on a|retains signed Market Economics|expires Market Economics|read-only preview rejects|observes validated negative|publishes Gate.io scanner diagnostics' --pool=threads --maxWorkers=1 --no-file-parallelism
pnpm --filter @arbix/dashboard exec vitest run src/pages/PaperExecutionMonitor.test.tsx src/api.test.ts --testNamePattern 'read-only preview|reads one scoped status snapshot|PAPER-03 metadata|strict OKX metadata|market metadata' --pool=threads --maxWorkers=1 --no-file-parallelism
pnpm --filter @arbix/market-engine typecheck
pnpm --filter @arbix/dashboard typecheck
pnpm --filter @arbix/market-engine exec vitest run src/runtime/paper03-okx.test.ts --testNamePattern 'denies a candidate at recheck|keeps the OKX partial fill' --pool=threads --maxWorkers=1 --no-file-parallelism
```

At the fixture reference of 100 USDT/BTC, the smallest legal pair size was 0.05 BTC. One route required 5.005 USDT at the buyer, 0.05 BTC at the seller, and a 5.005 USDT hold at each venue. The marked seed to fund both sides at all three venues was 30.015 USDT at that minimum or 36.018 USDT for the selected 0.06 BTC size. Fixtures actually supplied 37.2 USDT in marked inventory and used 39 USDT of configured venue allocations under the 40 USDT ceiling. The projected inventory, active exposure and settled amounts are separate.

No exchange requests, application or dashboard launch, dashboard build or public trial ran. The public OKX quote minimum, size-cap denomination, suitable current fees, available funding and public execution remain unverified. The operator launcher stays on Binance and Bybit. No SQLite migration was needed. PAPER-03 execution acceptance and OPS-02 remain pending.

## Phase 3 OKX BTC/USDT public metadata verification

On 2026-12-21 UTC, the clean `bbce5e5` checkout made five successful sequential public REST reads. Each used `Invoke-WebRequest -UseBasicParsing -TimeoutSec 8 -MaximumRedirection 0`. The restricted shell initially returned connection errors with no HTTP response at 09:26:21 UTC. A foreground network-approved batch made the four single-symbol reads, then one separate Binance reference read resolved the market notional boundary. All five returned HTTP 200. The run used no automatic retries, WebSockets, account endpoints, application launch, builds, or test reruns.

| REST read | Received UTC | Relevant response values |
| --- | --- | --- |
| [OKX instruments](https://openapi.okx.com/api/v5/public/instruments?instType=SPOT&instId=BTC-USDT) | 09:26:47.279 | `code=0`, `instId=BTC-USDT`, `instType=SPOT`, `state=live`, `baseCcy=BTC`, `quoteCcy=USDT`, `tradeQuoteCcyList=["USDT"]`, `minSz=0.00001` BTC, `lotSz=0.00000001` BTC, `tickSz=0.1` USDT, `maxMktSz=1000000` USDT, `maxMktAmt=1000000` USD, `groupId=12`, `ruleType=normal`. HTTP Date 09:26:46 UTC. No market quote minimum field was returned. |
| [Binance exchange info](https://api.binance.com/api/v3/exchangeInfo?symbol=BTCUSDT&showPermissionSets=false) | 09:26:47.684 | `status=TRADING`, spot enabled, `MARKET` supported. `LOT_SIZE` min and step 0.00001 BTC, max 9000 BTC. `MARKET_LOT_SIZE` min and step 0, max 212.34430933 BTC. Tick 0.01 USDT. `NOTIONAL` min 5 USDT applies to market orders, max 9000000 USDT does not, `avgPriceMins=5`. Exchange time 09:26:47.125 UTC. |
| [Bybit spot instruments](https://api.bybit.com/v5/market/instruments-info?category=spot&symbol=BTCUSDT) | 09:26:47.936 | `retCode=0`, `category=spot`, `status=Trading`, `basePrecision=0.000001` BTC, `quotePrecision=0.0000001` USDT, `minOrderAmt=5` USDT, `maxMarketOrderQty=70` BTC, `tickSize=0.1` USDT. Legacy `minOrderQty=0.000001` and `maxOrderAmt=8000000` were returned. Bybit documents those fields as deprecated. Exchange time 09:26:47.415 UTC. |
| [OKX BTC/USDT ticker](https://openapi.okx.com/api/v5/market/ticker?instId=BTC-USDT) | 09:26:48.122 | `code=0`, `instType=SPOT`, `last=45403.3`, bid 45403.1 and ask 45403.2 USDT/BTC. Used the positive last trade as the marked-inventory reference. Ticker timestamp `1797845206873` was 09:26:46.873 UTC. |
| [Binance BTC/USDT reference price](https://api.binance.com/api/v3/referencePrice?symbol=BTCUSDT) | 09:27:48.232 | `referencePrice=45392.75142459` USDT/BTC. Timestamp `1797845267002` was 09:27:47.002 UTC. Used this value for Binance's market `NOTIONAL` check only. |

**Rule eligibility · Blocked.** OKX documents `minSz` and `lotSz` in BTC for this spot instrument, `maxMktSz` in USDT, and `maxMktAmt` in USD. Spot market order size can use base or quote units, with quote the default for buys and base for sells. Neither the public instrument row nor the reviewed official rules established a quote-currency minimum for ordinary BTC/USDT market orders, or affirmatively established that no such floor applies. The current normalizer requires instrument-specific quote minimum evidence. The base minimum, a price-times-quantity conversion, and limits for copy trading or other order types do not supply it. The current runtime also models the USDT `maxMktSz` from reviewed evidence and has no separate USD `maxMktAmt` check. The caps are far above the scoped paper budget, but their units remain distinct. [OKX public instruments](https://www.okx.com/docs-v5/en/#public-data-rest-api-get-instruments) · [OKX market-order sizing](https://www.okx.com/docs-v5/en/#order-book-trading-trade-post-place-order) · [OKX spot rules](https://www.okx.com/trade-market/info/spot)

**Fee rate · Verified as a public estimate.** OKX maps the observed SPOT group `12` to Spot Group 1. The published regular schedule lists a 0.1000% taker rate. Fee tiers and applicable schedules vary. The configured `okx-spot-paper-v1` USDT charge remains a paper assumption. OKX documents a base-currency fee on buys by default, optional quote-currency payment on buys, and a quote-currency fee on sells. Account rates and settings were outside this check. The API guide also describes a 5% additional market-order quote freeze for risk checks. The funding sensitivity below treats it as extra OKX buyer inventory, separate from fees and the paper reservation. [OKX instrument fee group](https://www.okx.com/docs-v5/en/#public-data-rest-api-get-instruments) · [Regular Spot Group 1 schedule](https://www.okx.com/en-gb/help/important-notice-consolidation-token-pairs) · [Fee currency and account rates](https://www.okx.com/help/trading-fee-rules-faq) · [Market order quote freeze](https://www.okx.com/docs-v5/en/#order-book-trading-trade-post-place-order)

**Quantity and funding.** The least common increment of the observed base grids is 0.00001 BTC. At the Binance filter reference, 0.00011 BTC values to 4.9932026567049 USDT and fails its 5 USDT floor. The next increment, 0.00012 BTC, values to 5.4471301709508 USDT there and 5.448396 USDT at the planning mark, above the published Bybit floor at that mark. This is the Binance–Bybit minimum at the captured references and a lower bound for a three-venue comparison. No three-venue execution quantity is validated without the OKX quote rule and current executable books. [Binance spot filters](https://developers.binance.com/en/docs/products/spot/filters#notional) · [Bybit spot rules](https://bybit-exchange.github.io/docs/v5/market/instrument)

The table uses decimal arithmetic, the 45403.3 mark, and the current 0.001 paper taker rate at each venue. For quantity `q`, marked leg notional is `N = q × 45403.3`. One route needs `1.001N` USDT at the buyer and `q` BTC at the seller. The capital manager holds the larger fee-inclusive leg value on each venue, or `1.001N` each at equal reference prices. Supporting all six directions initially needs both balances on each venue, so marked inventory is `3 × (2.001N)`. Three venue allocations must sum to no more than 40 USDT and each cover the applicable hold, while one active cycle contributes two holds to global exposure. These figures assume no existing holds and use the engine's USDT paper budget convention. [Capital manager](../apps/market-engine/src/portfolio/capital-allocation-manager.ts) · [Existing sizing targets](../apps/market-engine/src/ops/paper03-profile.ts)

| Quantity and purpose | Marked leg notional | Buyer USDT and same-mark hold per venue | Paired hold | All-six marked inventory |
| --- | ---: | ---: | ---: | ---: |
| 0.00012 BTC · known-rule minimum | 5.448396 | 5.453844396 | 10.907688792 | 32.706721188 |
| 0.00014 BTC · largest grid quantity within the 40 USDT marked budget | 6.356462 | 6.362818462 | 12.725636924 | 38.157841386 |
| 0.00015 BTC · next grid quantity | 6.810495 | 6.817305495 | 13.634610990 | 40.883401485 |
| 0.00022 BTC · current 10 USDT target | 9.988726 | 9.998714726 | 19.997429452 | 59.962322178 |
| 0.00033 BTC · current 15 USDT target | 14.983089 | 14.998072089 | 29.996144178 | 89.943483267 |

Adding the OKX buyer's 5% quote buffer would bring the marked all-six seed at 0.00014 BTC to 38.475664486 USDT. The maximum grid quantity stays 0.00014 BTC in that sensitivity. The 15 USDT target also requires at least 44.994216267 USDT of configured allocations across three venues at the reference. The 10 USDT target fits the allocation bound but cannot fund both assets at all three venues within the marked inventory ceiling. Full funding would require a separately reviewed smaller target and a verified OKX quote floor that permits it.

**Allocation and decision.** Keep 20 USDT of paper allocation per venue on Binance and Bybit and zero on OKX. Keep the existing seed direction with Binance holding 20 USDT and Bybit holding 0.00039644 BTC at the captured reference, worth 37.999684252 USDT together. For future planning only, at the existing 0.00022 BTC quantity, Binance 10.50 USDT and 0.00023 BTC each on Bybit and OKX would mark to 31.385518 USDT. Three 13 USDT allocations would support two initial sell destinations from Binance at the reference if OKX rules and later approval permit it. Reverse directions would start unfunded. No transfer is assumed. A three-venue trial is **not ready**. The next decision is whether to obtain authoritative OKX quote-minimum evidence and separately review the required sizing and enrollment changes. PAPER-03 execution acceptance and OPS-02 remain pending.

## Received-asset fees and bidirectional PAPER-03

Verified offline on the worktree based on `a70845b`. Official OKX spot documentation and the recorded 2026-12-21 BTC/USDT response establish the base minimum and market cap units. They do not establish a separate quote minimum for ordinary spot market orders or explicitly confirm its absence. OKX stays blocked under the existing validation. Its private fee settings were outside this review. [OKX instrument rules](https://www.okx.com/docs-v5/en/#public-data-rest-api-get-instruments) · [OKX spot fee currency](https://www.okx.com/help/trading-fee-rules-faq) · [Recorded metadata](#phase-3-okx-btcusdt-public-metadata-verification)

The Binance regular and Bybit VIP 0 crypto-to-crypto spot schedules publish 0.10% taker fees. Both describe payment in the received asset under the ordinary convention. The bidirectional profile uses the versioned `spot-received-v1` estimate for those two venues. It charges base on buys and quote on sells. It uses eight decimal places and rounds the cumulative modeled fee upward, then charges only the increment on partial fills. That precision and rounding are paper policy. Actual per-fill precision, discounts, regional settings and account rates remain unverified. The one-direction profile and existing unversioned ledger contexts retain the prior quote-fee convention and recovery interpretation. [Binance spot schedule](https://www.binance.com/en/fee/trading) · [Binance fee currency](https://www.binance.com/en/support/faq/detail/e85d6e703b874674840122196b89780a) · [Bybit regular schedule](https://www.bybit.com/en/help-center/article/Trading-Fee-Structure) · [Bybit fee currency](https://www.bybit.com/en/help-center/article/Bybit-Spot-Fees-Explained)

At the saved 45403.3 USDT/BTC reference, the paper seed is 10 USDT plus 0.00021584 BTC per venue, or 39.599696544 USDT total. Replaying the published grid in decimal arithmetic yields candidate sizes of 0.00012, 0.00016 and 0.00021 BTC with same-mark paired holds of 10.9076888, 14.54358506 and 19.0884554 USDT. These are planning figures from the prior snapshot. Start derives the actual sizes from current metadata, the supplied mark, wallet balances, existing holds and allocation limits. The scanner shares the sorted depth for the bounded size set. It ranks funded, admissible net estimates at the existing 0.01 USDT floor and reprices only the selected route and size during the existing delayed recheck.

| Check | Result |
| --- | --- |
| Direction, sizing and funding | Both Binance-buy and Bybit-buy fixtures evaluated three legal sizes per direction. Depth made the middle size the best net opportunity. Each test made one guarded submission and held nothing during ranking. A lower ceiling with insufficient bilateral seed refused Start before adapters opened. |
| Fees and settlement | The middle-size fixture debited 7.326 USDT from the buyer, credited 0.073926 BTC after its fee, debited 0.074 BTC from the seller, and credited 7.688304 USDT after its fee. One durable ledger trade settled at 0.354978 USDT net. The base fee's marked value was expensed once. |
| Partial and restart | A 0.03333333 BTC partial used a 0.00003334 BTC rounded base fee. Reopen retained its hold and remaining fills charged only the incremental fee. A separate terminal unmatched buy could unwind 0.097902 BTC after its base fee. The original gross unwind size was rejected. The fixture reconciled wallet and P&L, released the hold durably and retained the protective latch. The same recovery would stay unresolved if the legal quantity grid or minimum notional prevented an exact offset. |
| Compatibility and scope | Default one-direction and ETH launch fixtures, prior fee and legacy recovery behavior, 90-second timed Stop, failed recheck guards, unchanged OKX exclusion, and read-only preview passed. The new monitor renders bounded sizes and actual estimated debits and credits through its existing scoped status read. |
| Focused engine regression | 32 passed across eight files, 277 outside the filter. |
| Focused dashboard regression | 5 passed in one file. |
| Package typechecks | Engine and dashboard passed sequentially. |

```powershell
pnpm --filter @arbix/market-engine exec vitest run src/api/server-runtime.test.ts src/arbitrage/depth-profit-calculator.test.ts src/market/okx-spot-rules.test.ts src/runtime/market-engine-runtime.test.ts src/runtime/paper-market-economics.test.ts src/runtime/paper03-okx.test.ts src/runtime/execution-tracker.test.ts src/portfolio/paper-trade-executor.test.ts --testNamePattern 'bidirectional PAPER-03|Decimal received|Phase 3 OKX normalized|excludes OKX with missing|PAPER-03 (prepares only|selects ETH|requires an explicit|uses only|Phase 2 retains)|at the delayed recheck|holds the sell fee|calculates buy and sell fees|records estimated fee|deducts base-denominated fees|rejects fee accounting|validates recovery wallet|keeps partial fills unresolved|persists recovery once|retries a committed recovery after restart' --pool=threads --maxWorkers=1 --no-file-parallelism
pnpm --filter @arbix/dashboard exec vitest run src/pages/PaperExecutionMonitor.test.tsx --testNamePattern 'one scoped status snapshot|read-only preview' --pool=threads --maxWorkers=1 --no-file-parallelism
pnpm --filter @arbix/market-engine typecheck
pnpm --filter @arbix/dashboard typecheck
```

No exchange API requests, public WebSockets, application launch, dashboard build, or market trial ran. PAPER-03 execution acceptance and OPS-02 remain pending. The Binance–Bybit bidirectional profile requires a separately approved trial for market-driven verification. [Operator runbook](PAPER_03_OPERATOR_RUN.md#launch-and-check-stopped-after-operator-approval)

## Bidirectional PAPER-03 operator preflight

On 2026-12-22 UTC, the approved BTC/USDT bidirectional trial was held at preflight on `339d8bf`. The operator required the dashboard to display the legal candidate sizes before Start. The current runtime initializes those sizes empty and selects them during Start after reading the current rules. It checks both wallets and allocations before creating feed adapters. The STOPPED dashboard therefore shows that sizes will be set from venue rules at Start. The read-only source check reproduced this sequence. No Start request was sent. [Runtime sizing](../apps/market-engine/src/runtime/market-engine-runtime.ts) · [Monitor display](../apps/dashboard/src/pages/PaperExecutionMonitor.tsx) · [Operator runbook](PAPER_03_OPERATOR_RUN.md#launch-and-check-stopped-after-operator-approval)

| Result | Check | Evidence |
| --- | --- | --- |
| PASS | Static venue and cap guards | The trial profile is scoped to Binance and Bybit. The protected trial limit is 40 USDT or lower, and the capital manager enforces the USD 50 hard ceiling. |
| PASS | Idle resource sample | At 08:46:53.161 UTC the Windows counters in a one-second sample reported approximately 3.117 GiB available and 6.4% CPU. This was an idle spot check. |
| FAIL | Display legal sizes before Start | The fresh session publishes an empty quantity list until Start runs rule discovery and sizing. |
| FAIL | Reuse current prebuild | The current input fingerprint differs from the existing receipt. A read-only local hash check at 08:46:51.321 UTC matched the checkout, receipt version, output files and asset references. The regular TypeScript verifier's loader returned `uv_os_get_passwd ENOMEM` in the restricted shell before it reached verification. No replacement build was prepared while the dashboard gate was unresolved. |
| NOT OBSERVED | Real trial and recovery | No reference was fetched and no isolated trial ledger or listener was opened. Feed coverage, runtime resource use, directional economics, ranking, recheck, settlement, timed Stop and reopen remain unobserved for this trial. |

PAPER-03 execution acceptance and OPS-02 remain pending. Existing trial evidence and latches were left intact.

## Bidirectional PAPER-03 public REST sizing preflight

The operator approved separate REST verification before Start and dashboard verification after Start. Five sequential BTC/USDT public reads returned HTTP 200 between 08:51:03.997 and 08:51:09.489 UTC on 2026-12-22, on the worktree based on `339d8bf`. The documented Binance last-price endpoint returned 45,466.86 USDT, used as the paper inventory mark. Binance's separate notional-filter reference was 45,492.32180924 USDT. Bybit's last was 45,466.1 USDT and its bid and ask were 45,465.0 and 45,465.1 USDT. Server times and the matching spot symbols were checked at capture. [REST receipts](../tmp/paper-03-bidirectional-preflight-550e79373159446a9056da6e3e3f2c03/rest-receipts.json) · [Binance market filters](https://developers.binance.com/en/docs/products/spot/filters#notional) · [Bybit spot instruments](https://bybit-exchange.github.io/docs/v5/market/instrument)

Binance BTCUSDT was `TRADING` with spot market orders enabled, lot step and minimum 0.00001 BTC, 0.01 USDT tick, 281.70199479 BTC market size maximum and a market-applicable 5 USDT minimum. Its market-specific quantity step and minimum were zero. Bybit BTCUSDT was `Trading` with base precision 0.000001 BTC, 0.1 USDT tick, 70 BTC market size maximum and a 5 USDT minimum. The replay fed only the captured instruments to the existing normalizers and re-used the actual shared-grid selector, Decimal fee model, in-memory wallet and capital manager. The shared grid was 0.00001 BTC. Each selected quantity passed the captured Binance filter reference and Bybit side-price checks in both directions. At 0.00011 BTC the Bybit bid yields 5.00115 USDT, so the smallest size can fall below the floor on a slight price move. [Replay used](../tmp/paper-03-bidirectional-preflight-550e79373159446a9056da6e3e3f2c03/check-sizing.mts) · [Exact sizing evidence](../tmp/paper-03-bidirectional-preflight-550e79373159446a9056da6e3e3f2c03/sizing-result.json)

The funding estimates use the common Binance mark and the 0.1% received-asset paper fee convention. Both directions have the same values at that common mark. Sell inventory required is the gross BTC quantity in each row. The buy fee is deducted from the BTC received and the sell fee from USDT proceeds. The exposure guard includes both fee-inclusive reservations.

| Gross BTC | Buyer quote debit (USDT) | Buy fee (BTC) | Sell fee (USDT) | Hold per venue (USDT) | Combined hold (USDT) |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 0.00011 | 5.00135460 | 0.00000011 | 0.00500136 | 5.00635596 | 10.01271192 |
| 0.00016 | 7.27469760 | 0.00000016 | 0.00727470 | 7.28197230 | 14.56394460 |
| 0.00021 | 9.54804060 | 0.00000021 | 0.00954805 | 9.55758865 | 19.11517730 |

The proposed fresh-ledger seed is 10 USDT and 0.00021554 BTC at each venue, worth 39.5998540088 USDT marked in total. The proposed active limit is 40 USDT with a 20 USDT allocation per venue and zero OKX allocation. These are calculations using the proposed seed and empty in-memory holds. Actual persisted balances, reservations, and venue allocations remain unobserved.

| Result | Check | Evidence |
| --- | --- | --- |
| PASS | Public REST and reference sizing | Three sizes qualified for both directions at the captured references under the proposed seed and limits. The runtime still needs to validate current rules and actual ledger funding before opening feeds. |
| PASS | Resource sample before preparation | At 08:52:40.399 UTC, available RAM was 2.327 GiB and sampled CPU was 21.38%. [Sample](../tmp/paper-03-bidirectional-preflight-550e79373159446a9056da6e3e3f2c03/before-build-resource.json) |
| FAIL | Publish verified dashboard | Used the existing preparation command once. Vite completed compilation in 361 ms. Windows refused the rename from the staging build into `tmp/arbix-paper-03-dashboard` with `EPERM`. The command exited 1 at 08:52:58.565 UTC. The preparation cleanup removed staging and the verified output and receipt were absent afterward. The failed publication was not retried. [Preparation log](../tmp/paper-03-bidirectional-preflight-550e79373159446a9056da6e3e3f2c03/dashboard-preparation.log) · [Timing](../tmp/paper-03-bidirectional-preflight-550e79373159446a9056da6e3e3f2c03/dashboard-build-timing.json) |
| NOT OBSERVED | Runtime trial | No application, trial ledger, Start, feed, automation or trade ran. Actual selected sizes and funding, recheck, timed Stop, settlement and reopen remain unobserved. |

The approved 90-second trial remains unused. A verified dashboard prebuild and explicit operator confirmation of the preflight are required before launch. PAPER-03 execution acceptance and OPS-02 remain pending.

## Windows PAPER-03 dashboard receipt publication

Investigated on the worktree based on `8799c73` on 2026-12-22 UTC. The previous log identifies `EPERM` at the second directory rename, from `tmp/arbix-paper-03-build-KEITqv/build` to `tmp/arbix-paper-03-dashboard`. Compilation, output hashing, receipt creation and moving the prior directory into staging had already completed. The `finally` cleanup then discarded both staged directories. A normal development bundle contained the same asset filenames but lacked a preparation receipt, so its checkout and build provenance could not be verified. [Original preparation log](../tmp/paper-03-bidirectional-preflight-550e79373159446a9056da6e3e3f2c03/dashboard-preparation.log)

At investigation time the destination and both staged directories were absent. No ArbiX process or listener on 5173 or 3001 was detected. The scratch directory showed no deny entries. Fresh scratch probes successfully performed both directory renames and an atomic receipt replacement. The original Windows refusal could not be reproduced or attributed to a specific process, stale handle or ACL from the retained evidence. An elevated Restart Manager query found no holders on the newly published files. [Rename probes](../tmp/arbix-dashboard-rename-probe-pFqEw0/probe-result.json) · [Published file holders](../tmp/arbix-dashboard-rename-probe-pFqEw0/published-artifact-holders.json)

The corrected preparation builds directly in a unique checkout-local directory. It verifies the inputs and complete assets, then publishes an atomic receipt that identifies that directory. A failed receipt rename preserves any active receipt and the verified staged build. The next explicit preparation revalidates and reuses that build when the inputs still match. The loader continues to accept a valid legacy receipt and rejects missing, incomplete, stale or foreign artifacts without invoking Vite.

| Check | Result |
| --- | --- |
| Focused serial dashboard artifact tests | 7 passed. Covered the normal and preview paths, legacy receipts, stale or corrupt assets, foreign checkout and directory rejection, and injected `EPERM` followed by publish-only recovery. |
| Market engine typecheck | Passed. |
| Checkout prebuild | One necessary compilation completed in 191 ms. The preparation command exited 0 at 09:00:05.291 UTC and published `tmp/arbix-paper-03-dashboard/build-OqESfF`. [Build log](../tmp/arbix-dashboard-rename-probe-pFqEw0/dashboard-preparation.log) · [Timing](../tmp/arbix-dashboard-rename-probe-pFqEw0/dashboard-build-timing.json) |
| Verify-only and prebuilt-only | The `--verify` command passed. The actual loader accepted the same checkout, input fingerprint and asset fingerprint for both the bidirectional PAPER-03 profile and read-only preview. [Verify-only log](../tmp/arbix-dashboard-rename-probe-pFqEw0/dashboard-verify.log) · [Loader evidence](../tmp/arbix-dashboard-rename-probe-pFqEw0/prebuilt-only-check.log) |

```powershell
pnpm --filter @arbix/market-engine exec vitest run src/api/local-dashboard.test.ts --pool=threads --maxWorkers=1 --no-file-parallelism
pnpm --filter @arbix/market-engine typecheck
pnpm --filter @arbix/market-engine exec node --import tsx src/api/prepare-paper03-dashboard.ts
pnpm --filter @arbix/market-engine exec node --import tsx src/api/prepare-paper03-dashboard.ts --verify
```

The verification opened no API listener, dashboard, feed or trial ledger and made no exchange request. The approved bidirectional trial remains unused. PAPER-03 execution acceptance and OPS-02 remain pending.

## Final bidirectional BTC/USDT PAPER-03 preflight

On clean `ec0d815`, five sequential public REST responses returned HTTP 200 from 09:05:55.418 to 09:05:57.513 UTC on 2026-12-22. The Binance BTC/USDT last price was 45,561.01 USDT and the Binance filter reference was 45,574.23056759 USDT. Bybit last/bid/ask were 45,559.2, 45,559.1 and 45,559.2 USDT. The normalized market notional floor was 5 USDT on both venues, and the Binance and Bybit lot increments of 0.00001 and 0.000001 BTC gave a shared increment of 0.00001 BTC. [REST receipts](../tmp/paper-03-bidirectional-79cf2f68cb644386a7223834087b75d9/rest-receipts.json) · [Sizing replay](../tmp/paper-03-bidirectional-79cf2f68cb644386a7223834087b75d9/sizing-result.json)

The existing selector passed all three sizes in both directions. Funding below uses the common Binance inventory mark, the configured 0.1% received-asset taker estimates and the existing conservative capital reservation calculation. These are estimates at the captured references. The sell wallet requires the indicated gross BTC size.

| Size and sell inventory (BTC) | Buy quote debit (USDT) | Buy fee (BTC) | Sell fee (USDT) | Paired capital hold estimate (USDT) |
| ---: | ---: | ---: | ---: | ---: |
| 0.00011 | 5.01171110 | 0.00000011 | 0.00501172 | 10.03344564 |
| 0.00016 | 7.28976160 | 0.00000016 | 0.00728977 | 14.59410274 |
| 0.00021 | 9.56781210 | 0.00000021 | 0.00956782 | 19.15475984 |

Ran the documented `pnpm --filter @arbix/market-engine exec node --import tsx src/api/prepare-paper03-dashboard.ts --verify` command, the saved sizing replay with the new receipts, and `.\scripts\Start-Arbix.ps1` with the isolated trial configuration.

| Result | Check | Evidence |
| --- | --- | --- |
| PASS | Verified prebuilt launch | The checkout-locked command verified `build-OqESfF`. The monitor route returned HTTP 200 and its HTML matched the verified bundle. No rebuild ran. |
| PASS | Actual SQLite startup and limits | At 09:07:18 UTC the scoped status reported a healthy file-backed ledger at `tmp/paper-03-bidirectional-79cf2f68cb644386a7223834087b75d9/paper.sqlite` with a writer marker. Actual balances were 10 USDT and 0.00021509 BTC per venue, worth 39.5994352818 USDT marked. Actual allocations were 20 USDT each, global limit 40 USDT, zero exposure and reservations, and no active or unresolved cycles. Source inspection confirmed the USD 50 hard cap. |
| PASS | STOPPED and scoped | Binance and Bybit BTC/USDT only, zero configured adapters, both books unavailable, and PAPER-01 opted in but idle with zero submissions and no candidate or observation. The 90-second window and one-submission limit were present and the timer had no deadline. [Scoped status](../tmp/paper-03-bidirectional-79cf2f68cb644386a7223834087b75d9/preflight-monitor.json) · [Checks](../tmp/paper-03-bidirectional-79cf2f68cb644386a7223834087b75d9/preflight-verification.json) |
| NOT OBSERVED | Runtime and execution | The launcher remains STOPPED and the trial is unused. Actual runtime sizes and funded routes require Start-time revalidation before any feed opens. Market economics, candidate recheck, guarded admission, fills, timed Stop, settlement and reopen were outside this preflight. |

No application Start, public WebSockets, automation activation, trades, builds, test suites or typechecks ran. PAPER-03 execution acceptance and OPS-02 remain pending.

## Explicit Binance and Bybit spot fees

Offline verification on the worktree based on `938fcaf`. The published regular 0.10% maker and taker figures are estimates when used in ArbiX. No account was accessed and no personal fees were verified. Fee fixtures are deterministic inputs. [Official fee sources and requirements](SPOT_FEE_CONFIGURATION.md)

| Check | Actual result |
| --- | --- |
| Configuration, API, funded sizing and runtime | **24 passed** serially. Covered explicit standard selection, pair- and venue-specific rates, both denominations, cumulative rounding, malformed input, blocked Start before feeds for missing fees, ETH inventory limits and bidirectional route selection. Exercised scoped fee evidence, scanner-to-executor agreement and SQLite reopen with changed configuration, durable partial settlement and unmatched base recovery. |
| Guarded executor regressions | **5 passed** serially. Covered base sell fee holds, exact fee accounting, durable pair settlement and recovery retry, and conservative existing third-asset fixture rounding. |
| Dashboard monitor | **5 passed** serially. Covered maker/taker rates, fee denomination, evidence and missing rows alongside independent estimate and settlement displays, one scoped refresh and preview Start protection. |
| Package typechecks and whitespace | Both package typechecks passed sequentially. `git diff --check` passed. |

```powershell
pnpm --filter @arbix/market-engine exec vitest run src/config/spot-fee-config.test.ts src/api/server-runtime.test.ts src/runtime/market-engine-runtime.test.ts --pool=threads --maxWorkers=1 --no-file-parallelism -t 'spot fee|standard estimates|invalid or ambiguous fee|cumulative side|sizes both ETH|missing fees|bidirectional PAPER-03|PAPER-03 uses only|current allocations|before feeds when required'
pnpm --filter @arbix/market-engine exec vitest run src/portfolio/paper-trade-executor.test.ts --pool=threads --maxWorkers=1 --no-file-parallelism -t 'holds the sell fee in base|exceeds the held amount|persists paired fills|persists recovery once|calculates buy and sell fees|rounds third-asset'
pnpm --filter @arbix/dashboard exec vitest run src/pages/PaperExecutionMonitor.test.tsx --pool=threads --maxWorkers=1 --no-file-parallelism
pnpm --filter @arbix/market-engine typecheck
pnpm --filter @arbix/dashboard typecheck
```

The first typecheck exposed a fee parser type inference error. The first dashboard regression run exposed a missing accessible table name. Both checks passed after correction. No live exchange requests, public feeds, application restart, build, credentials, trades or trial ran. The previously prepared dashboard belongs to the earlier source inputs. Prepare and verify a fresh build only for a later approved launch. PAPER-03 execution acceptance and OPS-02 remain pending.

## Phase 1 read-only trading terminal

Offline verification on the worktree based on `e370f8c`. All portfolio, position, candle and risk decision values in this verification came from deterministic fixtures.

| Check | Actual result |
| --- | --- |
| Engine and prebuilt-only dashboard verification | **13 serial tests passed.** The fixture API returned one bounded projection, reached all 100 rows across four pages, and distinguished Spot and Futures BTCUSDT and stale and unavailable marks. Checked malformed requests, chart overlays, and rejection of a terminal POST. Existing prebuilt verification accepted the current inputs and refused invalid artifacts in fixtures. |
| Futures risk evaluator | Included in the 13 engine tests. Verified default NORMAL, lowest eligible leverage, MEDIUM evidence checks, scoped HIGH approval and expiry, missing stop protection, stale inputs, stressed funding and loss, liquidation buffer, lot limits, insufficient processing capacity, and the USD 50 ceiling. |
| Terminal and legacy dashboard shell | **16 serial tests passed.** The terminal showed separate balances and consolidated P&L, reached the final fixture page with at most 12 rows mounted, and plotted a selected Futures instrument with four overlays. It used one request channel and paused hidden-tab refresh. Legacy shell regressions passed. |
| Typechecks | Market engine, dashboard and shared types passed sequentially. |

```powershell
pnpm --filter @arbix/market-engine exec vitest run src/api/terminal-fixture.test.ts src/risk/futures-risk-and-leverage-manager.test.ts src/api/local-dashboard.test.ts --pool=threads --maxWorkers=1 --no-file-parallelism
pnpm --filter @arbix/dashboard exec vitest run src/pages/TradingTerminal.test.tsx src/components/shell.test.tsx --pool=threads --maxWorkers=1 --no-file-parallelism
pnpm --filter @arbix/market-engine typecheck
pnpm --filter @arbix/dashboard typecheck
pnpm --filter @arbix/shared-types typecheck
```

An initial dashboard test exposed pagination controls being remounted during page changes. The controls now remain mounted during loading. An initial engine typecheck exposed a fixture test inference error and passed after the annotation fix. No application or exchange connection was opened, and no build or financial write ran. Browser paint performance and live-feed scale were outside this verification. The leverage evaluator has no application admission hook or durable decision writer. Phase 2 requires separate approval. PAPER-03 execution acceptance and OPS-02 remain pending.

## Phase 2 Binance Spot paper

Verified offline on the worktree based on `20e602b`. Book updates and fee data in the tests are fixtures. All Spot financial writes ran inside isolated test ledgers.

| Check | Result |
| --- | --- |
| Spot paper engine | **10 focused serial cases passed.** Covered fee-inclusive grid bounds, base and quote fees, partial entry and exit, cash and cost basis, take-profit and hard stop, continuation and regime exit, off-grid dust, reopen and guarded recovery, settlement, write rollback, capacity gates, strategy isolation, and preview and ledger separation. |
| Affected Phase 1/API paths | **9 existing cases passed serially** for terminal fixture data and prebuilt artifact handling. |
| Trading Terminal | **3 focused serial cases passed** including real Spot projection decoding from a fixture response, realized versus estimated fields, trade timestamps, missing marks, preserved fixture chart and pagination, read-only behavior and theme switching. |
| Typechecks | Market engine, dashboard and shared types passed sequentially. |

```powershell
pnpm --filter @arbix/market-engine exec vitest run src/spot/spot-paper-runtime.test.ts src/api/terminal-fixture.test.ts src/api/local-dashboard.test.ts --pool=threads --maxWorkers=1 --no-file-parallelism
pnpm --filter @arbix/dashboard exec vitest run src/pages/TradingTerminal.test.tsx --pool=threads --maxWorkers=1 --no-file-parallelism
pnpm --filter @arbix/market-engine exec vitest run src/spot/spot-paper-runtime.test.ts --pool=threads --maxWorkers=1 --no-file-parallelism
pnpm --filter @arbix/market-engine typecheck
pnpm --filter @arbix/dashboard typecheck
pnpm --filter @arbix/shared-types typecheck
```

An initial focused case found that top-level liquidity filtering made partial entries unreachable with the small strategy budget. The regime now measures bounded visible depth and the separate execution impact check still limits eligible asks. Typechecking caught a nullable fixture type and a book-depth helper inference issue which were corrected.

No public feed, order, production change or build ran. The existing loopback listener held port 5173. The source routes were verified in fixtures. Public rule parity, live-book fill realism, real resource load and strategy profitability remain unverified. The initial profile enrolls up to two fee-configured instruments. Simulated fills validate the existing normalized market rules against displayed book prices. Venue reference-price and queue parity need supervised evidence. A fee-created below-lot remainder stays visible and can block clean recovery. There is no write-off, transfer or automatic restart. Legacy PAPER-03 execution acceptance and OPS-02 remain pending.

## Unified trading terminal navigation

On the worktree based on `95c07ca`, 19 focused dashboard tests passed serially, including 14 shell cases and five terminal cases. They verified all 11 primary links, sidebar selection and browser history, legacy route access, fixture identification, paginated positions and chart selection, theme switching, read-only Start, and the Spot emergency action's use of the Spot control route in a mocked session. Dashboard typecheck and `git diff --check` passed. Initial checks exposed Vite fixture module resolution and outdated Home link assertions. Direct fixture imports and updated route assertions resolved those failures.

```powershell
pnpm --filter @arbix/dashboard exec vitest run src/pages/TradingTerminal.test.tsx src/components/shell.test.tsx --pool=threads --maxWorkers=1 --no-file-parallelism
pnpm --filter @arbix/dashboard exec vitest run src/components/shell.test.tsx --pool=threads --maxWorkers=1 --no-file-parallelism
pnpm --filter @arbix/dashboard exec vitest run src/pages/TradingTerminal.test.tsx --pool=threads --maxWorkers=1 --no-file-parallelism
pnpm --filter @arbix/dashboard typecheck
pnpm --filter @arbix/dashboard dev --mode terminal-preview
```

The local preview on port 5174 served Home, Positions, Futures and the App module with HTTP 200. Its terminal response reported 100 fixture positions and returned the selected Futures chart. Scoped status reported STOPPED, zero adapters, Start disabled and automation disabled. A POST to a fixture-only probe returned HTTP 405. The existing listener on port 5173 was left untouched. No build, exchange request, trading runtime or database access occurred for the preview. Browser visual review remains with the operator. PAPER-03 execution acceptance and OPS-02 remain pending.

## Binance terminal activity, charts and product cleanup

Tested the uncommitted worktree based on clean `d2e5718`. Tests ran serially with one worker at a time. Engine tests used isolated SQLite and mocked Binance responses.

| Check | Result |
| --- | --- |
| Engine and launcher helpers | **24 passed**. Verified UTC-day counts and net sell slices across midnight, migration and reopen of a populated v1 test ledger, protection state, fixture and paper chart separation, separate Futures mark, cancellation at Stop, malformed OHLCV, retired API scope, and the existing prebuilt verification. |
| Dashboard | **7 passed**. Verified unavailable fixture trade stats, persisted paper activity, virtualized selection and intervals, distinct Futures mark and last trade, read-only demo, and Spot emergency control. An initial fixture clock at Unix epoch caused invalid historical candle timestamps. The fixture test now uses a realistic calendar date. |
| Typechecks | **Passed** for market engine and dashboard. Direct local binaries avoided pnpm's automatic dependency preflight after removing the unused test dependency. An earlier preflight was denied by the sandbox and installed nothing. |
| Loopback preview | **PASS**. Positions HTTP 200. The final page still reported 100 fixture positions and returned 24 monthly candles for demo USDⓈ-M BTCUSDT. Daily activity and persisted open summary were null. Status returned STOPPED, automation disabled and zero adapters. A POST to a fixture-only mutation probe returned HTTP 405. The existing listener on 5173 kept PID `10160`. |

```powershell
Push-Location apps/market-engine
node ./node_modules/vitest/vitest.mjs run src/spot/spot-paper-runtime.test.ts src/api/terminal-fixture.test.ts src/api/local-dashboard.test.ts --maxWorkers=1 --no-file-parallelism
node ./node_modules/typescript/bin/tsc --noEmit
Pop-Location
Push-Location apps/dashboard
node ./node_modules/vitest/vitest.mjs run src/pages/TradingTerminal.test.tsx --maxWorkers=1 --no-file-parallelism
node ./node_modules/typescript/bin/tsc --noEmit
Pop-Location
```

**Removed from the product:** Legacy Tools and its eight pages, route-specific CSS and components, unused dashboard decoders and test dependency, standard launcher access to legacy API routes and the cross-exchange runtime, and the standalone scanner with its two unused adapter wrappers. The maintained Binance adapter, shared books, fees, risk and durable recovery still serve their existing callers. The archived multi-venue scanner, clients and API harness remain needed by historical research, restart and evidence tooling. Historical databases, migrations, scripts with these callers, and the rollback checkpoint remain. Use a compatible archived checkout and matching bundle for historical UI reproduction. Keep a pre-migration copy if an older binary needs to reopen a Spot ledger.

**Pending:** Browser visual sign-off, public access to the chart endpoints, production deployment, Futures financial execution, PAPER-03 execution acceptance, and OPS-02. The only running preview is fixture-only. This batch did not start the trading application, make exchange API requests, write existing ledgers, run a market trial, or build production assets. Fixture smoke results and chart parser tests are distinct from real-market evidence.
