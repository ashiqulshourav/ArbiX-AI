# Testing and acceptance

## 2027-01-02 | rc.24 experimental exit selection

Working tree based on 0388ba6. Focused engine Vitest (--maxWorkers 1 --no-file-parallelism) passed 9 distinct cases across spot-paper-runtime, futures-paper-runtime, paper-decision-timeline and research. Dashboard TradingTerminal isolated cohort test passed. The initial ATR fixtures exposed a raw quote versus stressed cap stop discrepancy. Corrected the bound and reran the six executor cases. Spot scanner to settlement covered ATR 1m, ATR-Signal 3m, ATR-Trail 5m and Structural 1m. Futures LONG and SHORT used 3m closed breakout fixtures with supplied economics and a test revalidation hook, actual paper pricing, protective levels and TP settlement. Fixtures verify routing and accounting, not profitable outcomes or every trailing adjustment. TypeScript --noEmit passed serially in shared-types, market-engine and dashboard.

The tsx launcher failed Windows user lookup so the same prepare-dashboard.ts and stage-production.ts commands used Node transform-types with the existing local import resolver. Stale dashboard receipt required one bundle preparation (build-LLKLDY). One rc.24 stage, native SQLite and release hash verification including the final copy. Isolated launcher probes intercepted listen, denied external connections and checked the STOPPED API on first open, same-ID restart and distinct mixed overrides. All returned 100/100 capital, 5/5/10 loss limits, 200 cap, 10 positions, 5s cooldown, maximum 5x, seven strategies, live locked and zero network calls. New six-term file hash matched the reviewed source. No operator ledger opened or session started.


## 2027-01-02 | Controlled exit benchmark

Development working tree. scripts/exit-benchmark.mjs used Node with --experimental-transform-types --no-warnings --import ./tmp/fast-entry-price-audit/resolve-ts.mjs, first with default monthly files and separately with tmp/rc19-replay --depth. Outputs tmp/rc23-reassessment/{exits-final,exit-depth}.json. All nine March, June and September 2025 monthly Binance Vision archives (XRP Spot, STRK USD-M, 5m plus STRK funding) verified against published SHA-256. September reserved chronologically. No parameter search. The offline comparators supplied entries only. Exit definitions are experimental, not attributed to upstream implementations.

37,860 decisions after warmup. 3,485 directional events, 1,793 overlapping, 253 failed stop placement, 1,439 common comparisons (1,246 low volatility, 40 sideways, 78 bearish and 75 bullish). Common structural invalidation, adverse next-open quote with one tick each side, 3 bps entry stress, 11.9 USDT sizing before lot rounding. Spot base fee and exit lot residue charged conservatively. Fee assumptions 10/5 bps Spot/Futures per side. Spot 20 bps exits. Futures target 3 bps, stressed stop 100 bps, funding reserve based on 0.001 and conservative hourly cadence. Historical funding uses entry notional proxy. Limits 0.30/0.50 loss, 0.01 net and Experimental 1.0 R. Target comparison uses 5m and 1h levels, without full live context. ATR target 3 ATR, trailing variant tightens by 1.5 initial ATR from closed prices, signal variant exits next open after opposite prior-bar break. Stop first on ambiguity. Strategy holding cap and common embargo. Candle outcomes are cost sensitivities, not actual fills, liquidation validation or account acceptance.

Model | Cases | Wins | Net USDT | Mean | Settled drawdown
---|---:|---:|---:|---:|---:
Structural | 1 | 0 | -0.0608 | -0.06077 | 0.0608
ATR | 10 | 3 | +0.2585 | +0.02585 | 0.2342
ATR with trail | 10 | 1 | -0.4489 | -0.04489 | 0.4489
ATR with signal exit | 10 | 3 | +0.1353 | +0.01353 | 0.2342

September structural 1 loss, ATR 2/5 wins +0.2398, trailing 1/5 -0.1676, signal 2/5 +0.1165. All ten were STRK. Nine additional ATR scenarios (five structural net floor and four ratio denials) contributed +0.3193. The single matched trade lost 0.0608 in every arm. ATR still blocked 426 by risk, 207 by net and 796 by ratio. Evidence does not establish a superior exit on common trades.

Independent depth check on seven later archived windows, 105 five-minute timestamps. Eight events, two overlapping, one stop failure, one depth/cap failure. Four passed paired book checks but none cleared costs or risk. No closing fills inferred. No EMA200 hourly warmup in short tapes. No same-date depth for monthly simulations.

Embedded decimal cash-flow, entry rounding and ratio assertions passed. Engine Vitest research.test.ts -t "explains modeled net economics" serial and tsc --noEmit passed. Estimated fee previously used the unadjusted target, net already used adverse proceeds. Masked reader output-path fixture passed with dummy Node output after correcting the test substitution. Three new sanitized account receipts 15+ seconds apart, 0.0002/0.0005 maker/taker, 4h public cadence, 5000 tier cap, BANK/INIT maintenance 0.02 and XPL 0.01. Six-term manifest parsed offline through the Development loader with zero plans. No staging into release state.


## Decision reassessment

2027-01-02, Development working tree based on 0388ba6. SQLite quick_check passed on local copies with corresponding WAL. No original ledger edits. The operator reported two one-hour sessions. The retained pre-admission tails cover 10:44:09?11:15:35 and 12:07:51?12:17:26 UTC, not two full hours. No Spot fills or Futures receipts in these copies. The independent journal retained two ENAUSDT Spot breakout 3m denials. The first sizing attempt yielded 0.09113240 net versus 0.09811017 stressed loss (0.929 R versus 1.0 required, preliminary estimate 1.718). The second exceeded the stressed VWAP cap. Never join these earlier attempts to unrelated later screen rows.

Of 512 pre-admission rows, 66 were Spot exits and 446 screen denials. Of 329 Futures rows, 147 were outside the three reviewed contracts. This is opportunity cost, not evidence of missed trades. First blockers were 164 price drift, 25 tick/stress drift, 79 stop distance, 76 buffered target at/behind entry, 64 net floor, 18 stressed ratio, 12 friction, 3 invalid stops, 3 ATR envelope and 2 missing inputs. Recorded evaluation counts, distinct instrument/strategy/confirmation keys, average seconds from close and price drift counts respectively were 109/79/28/29 (1m), 99/49/84/32 (3m), 123/51/139/36 (5m), 115/45/445/67 (15m). This measures age on repeated evaluations, not network latency. Screening pages survived but full-universe coverage and every historical outcome cannot be recovered.

### Paired offline evidence

From the root run `node --experimental-transform-types --no-warnings --import ./tmp/fast-entry-price-audit/resolve-ts.mjs scripts/compare-decisions.mjs` with the original local archives. The saved local summary is tmp/rc23-reassessment/paired.json. Seven longer prior tapes (524 books), ten additional windows (443) and the latest three chronological comparison windows (157) yielded 860, 62 and 18 usable instrument/interval closes. First eligible post-close snapshot per window, unique setup key includes product, instrument, model, side, interval and confirmation. Archives previously available to research are a retrospective split, not pristine prospective validation. Ranges overlap across intervals and models. No sample independence claim.

| Family | BUY / LONG / SHORT | Unique | Structural plan | Passed costs |
| --- | --- | ---: | ---: | ---: |
| Experimental | 31 / 63 / 84 | 178 | 101 | 0 |
| Independent references | 25 / 29 / 29 | 83 | 39 | 0 |

Experimental breakout, boundary, sweep, pattern and momentum generated 46, 45, 40, 42 and 5 setups respectively. Reference mean reversion, momentum and compression generated 47, 24 and 12. Trend pullback had zero in 706 EMA-ready comparisons. Only four short-archive frames had paired derivatives observations, no directional or contrarian signals and no reliable ratio history. Latest split yielded 4 versus 5 signals, 3 versus 3 priced. Warmup differs by model. 134 experimental and 55 reference signals were low volatility.

Shared structural policy blocked 49 versus 23 at the buffered obstacle. Among priced plans, 61/17 missed net reward, 32/15 missed directional friction, 7/6 missed 1.0 stressed ratio and 1/1 lacked inputs. No passes at 0.75 or 1.25 either. Common pre-screen uses recorded fees or archived scenario rates, depth spread, adverse slippage and stressed exits, 12 USDT Spot sample and minimum Futures lots. No plan advanced to full funding, reservation, liquidation or fill evaluation. No empirical expectancy, win rate, profit factor, drawdown, MFE or MAE can be reported. No causal claim that a farther target was reachable. No release or manual session authorized by this verification.

### Focused checks

Engine Vitest runs with --maxWorkers 1 --no-file-parallelism selected 14 distinct cases across reference-models, research, spot-paper-runtime, futures-paper-runtime and paper-decision-timeline. Both mirrored reference fixtures passed after correcting the synthetic breakout high and pullback low. Covered sliced input, gaps, warmup, reviewed expiry with held priority, independent interval journal keys, experimental thresholds, reversals, revalidation and Spot 1m/3m/5m settlement. Futures tested guarded LONG and SHORT from supplied signal fixtures, not full automatic discovery. Five affected executor cases reran after journal wiring. Engine and shared-types TypeScript --noEmit passed after a fixture literal type correction. No production or market execution.

### Research references

[Freqtrade](https://github.com/freqtrade/freqtrade) [strategy timing](https://www.freqtrade.io/en/stable/strategy-customization/) and [lookahead analysis](https://www.freqtrade.io/en/stable/lookahead-analysis/) informed independent rules and prefix checks. These are original comparators, not replicas. [FreqAI](https://www.freqtrade.io/en/stable/freqai/) and [AI-Trader](https://github.com/HKUDS/AI-Trader) remain future work for rolling model comparisons and provenance. [Coinrule](https://coinrule.com/signal-trading-bot/), [Velotrade](https://velotrade.com/blog/ai-trading-signals) and [AutoBotSignal](https://autobotsignal.io/) supplied signal-interface context only. No imported strategy code, performance claims, external alerts, ML or LLM dependencies.

## 2027-01-02 | rc.23 Experimental Paper intervals

Working tree 0388ba6. Seven focused Vitest checks passed serially (--maxWorkers 1 --no-file-parallelism) in research.test.ts, spot-paper-runtime.test.ts and futures-paper-runtime.test.ts. With no 15m candles, a synthetic book and closed bars yielded three eligible breakout intervals. Invalidating the winner retained a different interval. The guarded Spot executor recorded a buy and sale in temporary SQLite. Separate Futures fixtures covered 3m LONG and 5m SHORT with independent reserves. These tests do not demonstrate market performance or actual exchange fills. Engine and dashboard tsc --noEmit passed. prepare-dashboard.ts verified build-jqh8lP. stage-production.ts 0.1.0-rc.23 and Start-Arbix.ps1 -Verify passed. Isolated Fastify injection with network denied at R:R 1.0 returned STOPPED, 100/100, caps 5/5/10, exposure budget 200, position cap 10, cooldown 5s, zero network attempts. No market session started.

## 2027-01-02 | rc.22 Experimental Paper Trading

Working tree 0388ba6. Serial Vitest with --maxWorkers 1 --no-file-parallelism. Scoped research.test.ts and paper-decision-timeline.test.ts checks covered the three floors, 0.01 USDT net minimum, directional evidence, signal invalidation and partial-close deduplication. The original broad support exceeded the momentum stop envelope. A confirming-bar invalidation and a valid wick fixture exercised admission without increasing the limit. Spot and Futures runtime and paper-cohort-risk fixtures passed. Both Futures sides rejected the first 2.20 price-distance fixture on stressed economics including fees and funding. Separate 2.40 fixture targets cleared that check and still required fresh revalidation. Two TradingTerminal.test.tsx rendering checks passed. Market engine and dashboard node node_modules/typescript/bin/tsc --noEmit --pretty false passed.

Canonical prepare-dashboard.ts produced build-CxhAmg. stage-production.ts 0.1.0-rc.22 and Start-Arbix.ps1 -Verify passed with native SQLite, 1459 manifest files and live false. Manifest SHA256 08C28EB9F884083C802C4AFC5A16D045A30A76CA099F17CBD4BBA3E3CEDA62B4. Isolated tmp/rc22-verification/probe.mjs used Fastify injection with sockets and fetch blocked. All three PowerShell selections opened distinct STOPPED cohorts with 100 USDT each side, 5/5/10 loss limits, 200 exposure budget, zero entries or reservations, 10 positions maximum, 5s cooldown and zero network attempts. Reopening 0.75 retained the UUID. Its isolated backup verified. Real-market fills, comparative returns and current contract terms were not verified.

## Offline chart comparison

Development working tree. In apps/market-engine ran node node_modules/vitest/vitest.mjs run src/research/research.test.ts -t 'handles guarded setup|continues bounded enrolled' --maxWorkers 1 --no-file-parallelism (6 passed) and node node_modules/typescript/bin/tsc --noEmit --pretty false (passed).

Local tmp/structural-shadow-study/check-setup.mjs used versions.mjs and the existing TS resolver to evaluate breakout v1 and v2 without changing deployed rules. Seven hash-pinned archives. Selected the first observed post-close book within 3 seconds per instrument/timeframe/close where price broke the previous 20-bar range or a directional candle/chart pattern confirmed. No future returns or strategy outputs used to select cases. 103 cases (74 one-minute surge lane, 20 five-minute and 9 fifteen-minute), 25 upside and 57 downside range breaks. All 32 pattern labels reproduced in the pipeline, a consistency check only. Breakout v1 yielded 10 entry-side technical signals, 4 failed stop distance, 4 lacked targets, 2 reached pricing. ATR-confirmed v2 yielded 8 and 1 respectively. Across all strategies 10 vs 9 plan observations, none met minimum net. No fill, position management or profitability inference. Reused dates, estimated fees and sampled sizes do not establish independent performance. No new collection.

## Structural room first

Development working tree, 2027-01-02. From apps/market-engine ran node node_modules/vitest/vitest.mjs run src/research/profit-room.test.ts src/research/research.test.ts --maxWorkers 1 --no-file-parallelism -t 'profit room|handles guarded setup|continues bounded enrolled'. After correcting a bid-side fixture and preserving invalidation on skipped books, 7 passed. Additional room-first integration case passed with the same flags and -t room-first. Engine node node_modules/typescript/bin/tsc --noEmit --pretty false passed.

Public-only timed captures via tmp/structural-shadow-study/early.mjs and early2.mjs. Corresponding early-report.mjs and early2-report.mjs used the local resolver and early-hook.mjs to measure independent stressed ratios. Paired chronological shadow simulations on identical recorded depth with standard estimated fees, adverse slippage and existing two-book confirmation. Baseline books / selected books / baseline plan observations / retained plans:
- Initial gainers 70 / 0 / 40 / 0. Interrupted losers 27 / 0 / 4 / 0, no stop receipt.
- Later gainers 34 / 5 / 5 / 0 (BICO 1m timeout). Later losers 9 / 0 / 2 / 0, host CPU over 85% for at least 10 seconds.
- 48 baseline plans had measurable stressed ratios, median 0.544 and maximum 4.063. None passed all gates. Five USUSDT LONG book observations cleared the preliminary bound, none had qualifying plans. Zero entries or closes in both arms. No realized expectancy, drawdown or proof of retention. This measured hypothetical detail coverage using cached public frames and shadow sample sizes, not engine resource savings or full-universe execution. No release.

## Profit room screen

Development 0388ba6 plus working changes. From apps/market-engine ran `node node_modules/vitest/vitest.mjs run src/market/market-activity.test.ts src/research/profit-room.test.ts src/research/research.test.ts --maxWorkers 1 --no-file-parallelism -t 'profit room|ranks gainers|handles guarded setup|actual continuous guarded scanner|shares a broad screen|continues bounded enrolled'` (10 passed). Reran only market-activity.test.ts with the same serial flags after adding the catalogue fee floor (one passed). Engine `node node_modules/typescript/bin/tsc --noEmit --pretty false` passed.

From root ran `node --no-warnings --import ./tmp/fast-entry-price-audit/resolve-ts.mjs ./tmp/structural-shadow-study/replay.mjs room` against saved revised.json. Same estimated fees, adverse fills and seven windows as shadow v2 below. October 438 books yielded 88 → 0 candidate-side observations. November/December 593 books yielded 212 → 0. Of 355 individual later strategy plans, 120 failed directional friction, 116 minimum net or unavailable, 119 stressed reward/risk. Zero fills or closes both variants, net realized zero and no estimable expectancy or trade drawdown. This isolates the new screen on previously seen chronological holdout data with sampled legal quantities. It cannot validate full-universe ranking, combined execution or profitability. No release.

## Shadow v2 replay

2027-01-02 · Development dirty tree based on 0388ba6. From apps/market-engine, `node node_modules/vitest/vitest.mjs run src/research/pattern-shadow.test.ts src/research/research.test.ts --maxWorkers 1 --no-file-parallelism -t 'models |allows neutral|reuses aligned|starts only by request|confirms closed pullbacks|uses confirmed structural|uses a closed 3m|gives fast entries'` passed 11 selected tests (30 excluded). `node node_modules/typescript/bin/tsc --noEmit --pretty false` passed. Covered boundary expiry, gaps, paired books, expiry suppression and later confirmation, mirrored 1m/3m retest and pullback fixtures, directional previous levels, stop bounds and existing reward checks.

From checkout root ran `node --no-warnings --import ./tmp/fast-entry-price-audit/resolve-ts.mjs ./tmp/structural-shadow-study/replay.mjs baseline` before changes and the same with `revised` afterward. Local receipts in tmp/structural-shadow-study/{baseline,revised}.json. Seven hash-checked archive windows from tmp/pattern-library-study/plan.json, XRP Spot and STRK/HOME USDⓈ-M, reconstructed cache cadence, available timed executable books, 3 bps adverse execution per leg, estimated taker 10 bps Spot and 5 bps Futures. Funding windows guarded, no accrual. The original and revised baseline lanes isolate structure rules from pattern vetoes. A candidate counts one side at one book. Setups deduplicate strategy, side, interval and parent/trigger confirmation per window.

| UTC dates in 2025 | Books | Candidates v1 → v2 | Setups | Queued | 5m unavailable | Fills |
|---|---:|---:|---:|---:|---:|---:|
| Oct 1 | 438 | 49 → 88 | 15 → 16 | 26 → 12 | 343 → 0 | 0 → 0 |
| Nov 1 and Dec 1 | 593 | 126 → 212 | 58 → 49 | 68 → 32 | 468 → 0 | 0 → 0 |

Later v2 candidates included 14 BUY, 73 LONG and 125 SHORT. Of 49 setups, three used 1m pullbacks and one used a 1m retest. No 3m trigger occurred. First failures across 32 attempts were 11 reward/risk, eight net reward or unavailable, eight drift/stress, three changed structure/direction and two expired. Both pattern-assisted lanes also had zero closes. No realized trades to estimate expectancy or drawdown. These reused windows test chronology and coverage only. Sparse books and limited higher-frame history prevent profitability conclusions. No new capture or deployment.

## Standalone rc.21 pattern shadow

**Focused offline verification, January 2, 2027.** The Development working tree passed nine distinct Engine cases and one dashboard case. Commands used `node node_modules/vitest/vitest.mjs run` with `--maxWorkers 1 --no-file-parallelism` in each package. Engine coverage comprised the six `src/research/pattern-shadow.test.ts` cases, the serial product sampling case in `src/market/binance-market-intelligence.test.ts` and the pivot causality and diagnostic timeline cases in `src/research/pattern-research.test.ts`. The dashboard selection was `src/pages/StrategyResearch.test.tsx -t 'selects pattern-shadow'`. Both packages passed `node node_modules/typescript/bin/tsc --noEmit --pretty false`. A coarse Spot lot step initially rejected a positive fixture after base fee rounding. That rejection remains a regression assertion alongside a legal finer-grid close. Other checks covered both Futures directions, charging both legs, replay of saved observations, no reads before explicit capture, neutral/opposing evidence, reusing frames and invalidating a missing next minute. Two serial products can obtain distinct books four seconds apart within the 15-second ceiling.

**Historical attribution.** Ran `node --no-warnings --import ./tmp/fast-entry-price-audit/resolve-ts.mjs ./tmp/rc21-verification/compare.mjs comparison.json` on seven hash-checked archives, retaining the previous four diagnostic holdout windows. The 112 baseline 15m evaluations produced 21 technical candidates and 12 structural plans across five distinct symbol/time/side observations. Of 280 fast observations none became a candidate. The two replay controls used the same prices, fee rates, legal lot steps, funding evidence and loss limits as the baseline. [Trace and gates](../tmp/rc21-verification/comparison.json)

| Plans | First failing check | Recorded evidence |
| ---: | --- | --- |
| 6 | STRK SHORT stressed executable bid below the original sell floor | Five at 0.11666499 vs 0.11676 and one at 0.11676496 vs 0.11686 |
| 4 | STRK SHORT net reward-to-stressed-loss below 1.25 | All four share one observation and a net target of 0.026287621005 USDT |
| 2 | SMC fee-inclusive cash above the study's 20 USDT order budget | HOME LONG 20.0062863 and STRK SHORT 20.005674519672 USDT. Both also had negative net targets. Mark range and stressed-loss checks passed |

Strict new same-side pattern support covered 0/21 candidates. The assisted policy with microstructure coverage and an unopposed neutral case retained 21/21. The financial and execution gates alone explain all twelve rejections. Zero closes in every arm leave net expectancy, trade drawdown and incremental value unmeasured. Previously viewed archives and incomplete higher-frame startup restrict this result to diagnostic use. The new 5m setup path and live public collection need independent forward evidence. No strategy promotion.

**Package verification.** Used the local Node TypeScript resolution hook with `prepare-dashboard.ts`, then `--verify` and `stage-production.ts 0.1.0-rc.21`. Dashboard `build-2q0TZW` was prepared once. Staged and published `Start-Arbix.ps1 -Verify` passed native SQLite and all 1,456 file hashes. Manifest SHA-256 `676eb5b8c8356e5237c709c3edab554cf2f8e7ee96c3e5bf37af323d90f23428`. An isolated PowerShell launch used Fastify in-process injection with outbound networking denied. It served the hashed Strategies script, returned STOPPED with three sides and seven strategies, rejected paper Start with HTTP 409, opened zero paper executors and closed without a tape or network attempt. Combining the cohort and shadow switches failed closed. The existing port and financial state were excluded from verification. [STOPPED receipt](../tmp/rc21-verification/stopped.json)

## Consolidated pattern research

**Offline verification.** Twenty-five distinct focused Vitest cases in `apps/market-engine/src/research/pattern-research.test.ts` ran with `--maxWorkers 1 --no-file-parallelism`. The last serial run selected the affected timeline case and the new extended-startup case. `tsc --noEmit` passed in `apps/market-engine`. Fixtures covered bullish/bearish structures, geometric tests, staged confirmations, false breakouts, wick and candle context, four SMC lifecycles, expiry, delayed pivots, missing minutes, forming bars, and rejection of future higher-frame input. An opt-in workspace fixture returned the same strategy decisions with and without diagnostic capture. These checks establish detector behavior, with performance separately unverified.

**Chronological comparison.** Seven hash-pinned archived windows used recorded Binance candles, mark and funding and five-level book snapshots. October 1 was development context. November 1 and December 1 were forward evaluation folds for the frozen pattern policy. These archives were previously inspected for rc.19, so the comparison is a diagnostic holdout for the new policy. It is not independent promotion evidence. The replay retained the baseline strategy rules, 3 bps executable stress, legal quantities, structural stops and targets, recorded funding, scoped fee assumptions and fixed paper risk gates. The optional comparison filter required same-direction newly confirmed pattern support, with SMC and mean reversion using scoped evidence. [Frozen plan](../tmp/pattern-library-study/plan.json) · [Replay receipt](../tmp/pattern-library-study/held-out.json)

Four held-out windows contained 19 observed confirmed pattern events. The 15m baseline recorded 2 Futures LONG and 19 SHORT conditions across 112 strategy evaluations. Twelve had structural plans. Six then failed fresh price checks, four failed minimum net reward or reward-to-risk, and two failed the protection, funding or stressed-loss checks. The 280 fast evaluations produced zero entry conditions. Neither baseline nor filtered policy opened a position. Closed trade count was zero throughout, so net expectancy and trade drawdown are unmeasurable. The tapes carried daily OHLC and partial 4H context with insufficient warmup for a daily or 4H regime. No policy activation or promotion followed. [Interpretation](PATTERN_RESEARCH.md)

## Standalone rc.20 scanner evidence

The release working tree passed all 15 focused Engine cases and two dashboard cases listed in the [scanner follow-up](#rc19-scanner-follow-up). Engine and dashboard typechecks passed sequentially. Built and verified `build-nfZJii` once. `-Verify` passed for 1,449 files and native SQLite in the staged and published releases. Manifest SHA-256 `b3f3e1bf993422e645b27147b37cbb98c233ac35284bcb4e1734c7f008569ec5`. [Publication](../tmp/rc20-verification/published-release.json)

The installed rc.19 `-CohortGuardedResearch -Backup` command produced a paired SQLite backup with its cohort receipt, reviewed terms, configuration and 60 catalogue receipts. SQLite integrity passed. rc.20 opened one restored copy, and rc.19 opened a second pre-upgrade restore. Each copy had only its path-bound portfolio metadata adapted to its isolated location. After graceful shutdown, all stored rows matched the original backup after path normalization. Spot 6 and Futures 3 schemas, recovery state, balances, P&L, two Spot fills, four session IDs and 1,024 historical decision rows were preserved. All eight checked original files kept their hashes. [Restoration receipt](../tmp/rc20-verification/restoration.json)

All 11 rc.20 pages rendered in Chromium through the original sidebar on the canonical loopback port. The served assets matched the package hashes. Both restores ran in STOPPED with live locked and no market request, session Start or order. The canonical port was free after verification. [Browser and launch receipt](../tmp/rc20-verification/browser-and-launch.json)

## rc.19 scanner follow-up

The Development working tree passed 15 focused Engine Vitest cases across `research.test.ts`, `momentum-surge.test.ts`, `market-activity.test.ts`, `binance-market-intelligence.test.ts` and `paper-decision-timeline.test.ts` with `--maxWorkers 1 --no-file-parallelism`. Two focused dashboard cases in `StrategyResearch.test.tsx` passed under the same serial settings. Engine and dashboard `tsc --noEmit` passed. Coverage includes independent post-close-depth diagnostics, minute warmup within one context request per turn, fresh recalculation after expiry, continued denial after price invalidation, new-candle re-entry, Spot inventory-only vs Futures SHORT, durable outcome retention, rank evidence and dashboard expiration.

The timeline retains 512 pre-admission records separately from its 1,024 routine observations. Expiry revisits are capped at 16 symbols and share the existing detail slot. No running market verification, replay, dashboard build or release packaging was performed for this follow-up.

## rc.19 capital-screened fast-entry replay

Prescreened STRKUSDT and HOMEUSDT Futures against separate reviewed bracket and commission evidence plus recorded public filters. Added Spot XRPUSDT under its recorded public filters. The replays apply those scoped rates, rules and 1× margin as counterfactuals to the historical windows. Each window's minimum legal lot consumed about 5.00–5.13 USDT within the 20 USDT intent cap and the corresponding 100 USDT simulated wallet. Model fees were 0.05% taker per Futures leg and the published 0.10% Spot estimate, with base commission and the sell step accounted for. No historical exchange account or order was used. [Selection](../tmp/rc19-replay/selection.json) · [Spot screen](../tmp/rc19-replay/spot-selection.json)

Seven public historical windows used Binance closed candles, mark and funding, plus matching Tardis five-level Binance depth and independent confirmation observations. High volatility meant the rolling 15m range reached the prior day's 80th-percentile 15m range. The additional bullish window was picked from candle return and turnover before requesting its depth. STRKUSDT rose 2.055% on 0.93M USDT turnover and fell 3.386% on 11.30M in separate windows. Both cohorts used the corrected 3 bps entry cap in the replay, with the original strategy predicates, structural targets, and risk budgets. [Gainer selection](../tmp/rc19-replay/gainer-selection.json) · [Window and gate receipts](../tmp/rc19-replay/replay-final.json)

The fast policy evaluated 490 minute observations, including 229 high-volatility observations. It produced zero entry-side technical signals. Spot recorded two bearish continuations as inventory-only SELL signals. No fast pullback qualified. On Futures, the first directional reason was the closed-impulse threshold in 482 of 698 valid direction checks and wick-only movement in 136 more. The full 15m screen made 196 strategy evaluations and produced 2 Futures LONG and 25 SHORT technical conditions. Structure rejected 15 of those 27, including 10 with a buffered target at or behind the adverse entry. Of the 12 with a structural plan, six failed fresh price checks, four failed net reward or reward-to-risk, and two failed protection, stressed loss or fee-inclusive funding. Both variants produced zero simulated entries or closes. Net expectancy is unavailable. The sample identifies where selectivity occurs and provides no evidence to relax a gate.

**Focused PASS.** Four Vitest cases checked legal fast caps, structural targets, guarded Spot sizing and guarded Futures LONG/SHORT direction admission. Both affected typechecks passed. Canonical dashboard `build-A23Va6` was prepared once for the changed inputs. No market session ran.

**Package PASS.** Verified all 1,449 shipped files and native SQLite before and after publication. Manifest SHA-256 `b9376756a16b376b7cbaae7e1a7d0b611ddc603abdfd3ea3d3567169441f61db`. A copied fixture opened under a different path was refused by the existing portfolio binding. The packaged launcher then verified default-off, explicit fast and invalid-profile cases using fresh isolated state. Both valid paths served the dashboard through in-process injection in STOPPED, reopened the same fresh cohort identity, and shut down cleanly. No listener, exchange request, ledger from the running release, or live activation was used. [Package receipt](../tmp/rc19-replay/published-release.json) · [Default smoke](../tmp/rc19-replay/packaged-default-final.log) · [Opt-in smoke](../tmp/rc19-replay/packaged-fast-final.log)

## Fast-entry execution pricing audit

**Pricing defect and correction.** The signal's executable touch also served as its order cap. Any adverse 3 bps moved the stressed price past that cap even on an unchanged book. On ETHUSDT the confirming close was 1,832.15, the confirmation bid/ask was 1,832.15/1,832.16 (0.0546 bps spread), and the 0.01 tick gave a legal buy cap of 1,832.71 for a modeled stressed fill of 1,832.709648. The structural target of 1,833.19 yielded −0.02427949578 USDT at 0.0065 ETH under the replay's costs. The Short calculation rounds in the opposite direction. Both runtimes keep the raw quote, stressed fill and adverse cap distinct. Tick allowances remain bounded by the original drift band, and admission budgets fees, depth, capital and risk at the cap.

**Offline PASS.** Five focused Vitest cases covered tick rounding, structural admission, Spot fee-aware sizing and rejection when the executable quote moves, and independent guarded Futures LONG / fast SHORT with revalidation. Market Engine and dashboard TypeScript checks passed on the Development working tree. No full suite, market session or build ran.

**Replay.** Six unchanged Spot holdouts, 324 minutes. Three fast intents passed entry stress and failed the existing 0.01 USDT fee-adjusted target gate. One of the original four intents was rejected earlier because the buffered target was at or behind the adverse cap. Zero fast closes. The legacy baseline and structural replay retain touch-price stress rejections and do not establish a comparative execution advantage. [Spot receipt](../tmp/fast-entry-price-audit/spot-after.json)

**Independent Futures sample.** SOLUSDT on March 19 and 20, 2024, from after 00:15 through 01:00 UTC. Ninety matched one-minute observations used closed candles, recorded best bid/ask size, paired quote observations, mark and archive funding. The full seven-strategy 15m screen produced 31 LONG and 102 SHORT technical conditions, of which 16 LONG and 22 SHORT passed structure. The fast 1m Surge produced one LONG condition that failed structure and zero SHORT conditions. On the fast SHORT side, 64 observations missed the closed surge threshold, nine were wick-only, nine lacked a range break, six failed volume or turnover, one faded and one lacked confirming imbalance. These are evaluation observations and can repeat across a 15m candle. Historical minimum was one SOL and minimum notional across the observations was 172.54884825–198.71887788 USDT. Capital prevented any fill at 1× under the tested policy. Full depth and after-cost expectancy remain unverified. [March 19 receipt](../tmp/fast-entry-price-audit/futures/sol19-directional-comparison.json) · [March 20 receipt](../tmp/fast-entry-price-audit/futures/sol-directional-comparison.json) · [Binance lot rule change](https://www.binance.com/en/support/announcement/detail/62e7f20e3f2d4313ab7b2147f51065c6)

## Fast-volume timeframe research

**Recorded evidence.** The 15m scan and executor contract was confirmed against source and a read-only copy of rc.18's bounded timeline. Many 15m candidates failed ordinary regime, range or momentum predicates before order validation. The structural entry drift band is 10–50 bps from the confirming close. Combined with the nearest buffered target and independent price-limit revalidation, this screens out moves that are already extended or offer too little after-cost reward. The original rules and thresholds were preserved.

**Offline PASS.** Focused Vitest cases cover both impulse directions, defended pullbacks, adverse or stale book veto, independent 1m Futures SHORT and 15m LONG admission, failed live revalidation, structural exits and new confirmation after invalidation. The optional fast policy uses the existing product-specific entry and risk executors. The live session and its ledgers were left in place.

**Independent Spot holdout.** A serial comparison used immutable recorded minute bars and paired depth, the fixed final 30% of six archived windows, 12 USDT comparison capital, 0.10% fee estimates per leg and 3 bps modeled execution stress. There were 324 held-out minutes and 322 fast-policy confirmation pairs. The seven-family 1m baseline recorded one closed Breakout at −0.025795768596 USDT. Structural and fast variants had zero closes, with no estimable expectancy. All four fast BUY intents failed stressed execution against their limits. No comparable historical Futures depth tape was available. [Comparison receipts](../tmp/fast-volume-research/held-out.json)

## rc.18 overnight and guarded Futures acceptance

**Recorded paper evidence.** Reconciled copies of the original rc.17 cohort after the launcher exited. One WLDUSDT hard-stop settlement produced −0.12971076 USDT net. Both products were flat. The bounded timeline retained 1,024 records through 02:02:29 AM Bangladesh time. Neither a normal Stop nor activity through 03:00 AM was established. Spot and Futures database/WAL hashes matched the audit copies after publication. The stale writer markers and original control state were retained. [Overnight accounting](../tmp/rc18-verification/overnight/reconciliation.json)

**Offline PASS.** Engine typecheck and five focused cases across `sessions/paper-session.test.ts`, `market/market-activity.test.ts` and `futures/futures-paper-runtime.test.ts`. Gainer/loser ranking kept distinct product histories and excluded unsuitable depth. Independent guarded LONG and SHORT used distinct contract evidence and structural revalidation. The same fixture rejected a BUY presented as a Futures signal. Activation waited for market and risk checks, retried within bounds and preserved Spot-only quarantine.

**Package PASS.** The canonical dashboard receipt reused `build-1Rj0Ra`. Staged `0.1.0-rc.18` once. `-Verify` checked 1,449 files and native SQLite, SHA-256 `116ed7d4bbdefb0ecdf98403f7788950d3347b3f6977aedb3e33a5af94962235`. An isolated in-process smoke verified the stopped launcher, market network lockout and served assets. Packaged ledger constructors reconciled a second copy of both overnight ledgers, including the single sell receipt, balances, cohort peaks and original lifecycle state. No operator ledger was opened by the package. [Publication](../tmp/rc18-verification/published-release.json) · [Reopen](../tmp/rc18-verification/packaged-ledger-reconciliation.json)

## rc.17 parked Futures and Spot admission

Read-only API and copied SQLite evidence showed Futures stopped after its current reviewed scope became eligible and one WLDUSDT Spot entry after the initial zero-entry snapshot. The dated counts in the handoff distinguish deduplicated strategy abstentions from admission rejections. Development preserves explicit session Start, blocks pending Futures warmup from submitting, revalidates portfolio and market evidence before adding Futures and backs off failed synchronization.

Market Engine `node ./node_modules/typescript/bin/tsc --noEmit` passed. Focused serial Vitest selections in `src/sessions/paper-session.test.ts` passed four cases covering a successful join only after risk and market checks, failed warmup, flat parking and Spot-only residual quarantine. The running package and its ledgers were not edited. The Development changes have no packaged or supervised market acceptance yet.

## rc.17 isolated paper cohort risk

**Offline PASS.** Tested on Development base `0388ba6` with the existing worktree changes and this implementation. Market Engine and Dashboard passed `node ./node_modules/typescript/bin/tsc --noEmit` separately. Focused serial Vitest runs used `run --maxWorkers 1 --no-file-parallelism` and named cases in `src/portfolio/paper-cohort-risk.test.ts`, `src/futures/futures-paper-runtime.test.ts` and `src/pages/TradingTerminal.test.tsx`. Six distinct engine cases and one Home case passed across focused runs. Coverage includes configuration bounds, separate scope locks, stale peer risk, position reserve before booking, risk identity and restart, incremental Futures marked risk, unavailable exit depth, Futures monitoring restart and the Home risk projection.

**Package PASS.** Built canonical dashboard `build-1Rj0Ra` once. `prepare-dashboard.ts --verify` confirmed its receipt. The final `stage-production.ts 0.1.0-rc.17` reused those assets. `Start-Arbix.ps1 -Verify` verified 1,449 files and native SQLite. Manifest SHA-256 `878d469152706146ed8fe431a1f23e0428ede818037a8ea6b8b8dbbab56ba9f4`. The packaged launcher fixture used in-process API requests and denied network access. It verified stopped startup, both wallets, three budgets, seven strategies, the shared pacing limits and the served assets. Injecting a Spot risk lock in the isolated fixture and restarting preserved its cohort ID and Spot headroom of zero while Futures retained 5 USDT and the combined scope retained 10 USDT. The packaged backup verified both fixture ledgers and preserved the cohort receipt and configuration. [Publication](../tmp/rc17-verification/published-release.json) · [Restart receipt](../tmp/rc17-verification/packaged-restart.log)

**Not observed.** No new market session, real Binance access, Futures Demo verification, live trading or strategy profitability. rc.16 and its ledgers remained in place.

## Standalone rc.16 paper residual quarantine

- Guarded Spot reconciles the current paper account and all booked fills before allowing the operator to quarantine known inventory. The retained fill receipts must agree with legal depth, quantity, notional, timestamps and fees. Only a synchronized pending exit proven below the lot or notional minimum qualifies. An ambiguous historical receipt or a residual whose full marked downside exceeds the remaining budget keeps monitoring and the latch active. Ordinary Production recovery and live lock are unchanged.
- An isolated fixture retained a 0.010-unit residual, 1.005004 USDT cost basis and 0.95 USDT downside at the observed mark. It counted toward the open-position cap and portfolio exposure while an unrelated guarded Spot fill was admitted. Futures could not participate. The ordinary maximum-loss check refused additional risk beyond the remaining budget. Stop retained the positions and re-latched recovery. The existing 40 bps partial-IOC minimum-notional buffer, 20 bps entry economics, and stressed partial-exit checks were also exercised.
- Nine focused Market Engine cases passed serially using `node ./node_modules/vitest/vitest.mjs run src/spot/spot-paper-runtime.test.ts src/sessions/paper-session.test.ts --maxWorkers 1 --no-file-parallelism` with filters for quarantine, partial IOC, protected splits and recovery. Two Dashboard cases passed using `node ./node_modules/vitest/vitest.mjs run src/pages/TradingTerminal.test.tsx --maxWorkers 1 --no-file-parallelism` with separate residual analysis and quarantine confirmation filters. After a reconciliation transaction adjustment, the two affected Engine cases passed again. Typechecks passed in Market Engine, Dashboard and Shared Types on base `0388ba6` with local changes.
- Packaged dashboard `build-4Qzme4` and precompiled rc.16 passed standalone `-Verify` on all 1,448 manifest files and native SQLite. The packaged API fixture exercised 11 routes in process without a listener, explicit consent, unchanged retained quantity and fill count, full residual downside and latching on Stop. rc.15 continued on port 5173. The release did not launch the operator state, fetch exchange data or modify existing ledgers. [Publication](../tmp/rc16-verification/published-release.json) · [Packaged fixture](../tmp/rc16-verification/packaged-quarantine.json)

## Partial IOC entry and residual analysis

- The captured `spot-20` partial buy was 1,335 PUMP gross, 1,333.665 PUMP fee-adjusted and 1,333 PUMP legally sellable. The historical 20 bps test cleared 5 USDT at 5.005415. The new depth-limited admission check uses a 40 bps lower price for the minimum-notional check and holds execution economics at their existing 20 bps model. At tick-rounded 0.003747 USDT the same lot is worth 4.994751 USDT. The fixture rejects it before a ledger write and accepts a 1,340 PUMP partial with a legal buffered exit. Repricing a smaller adaptive order from the same thin book retains the stronger check. [Captured entry](../tmp/rc15-pump-exit-review/position20-receipt.json)
- The guarded Spot fixture reopened a previously recorded partial with a pending hard stop. It required fresh synchronized depth, logged the verified below-minimum inventory and preserved basis, valuation, loss, quantity, fill count and latch. When legal depth returned, the existing guarded paper sell wrote the actual net loss and zero-realizable sub-lot audit. The session fixture showed research refresh activity without entry Start, latch reset or removal of open exposure. A resource guard stopped the analysis scan while monitoring stayed active. The dashboard fixture required operator confirmation and hid Start and Reset throughout residual analysis.
- Eight focused cases passed serially on Development base `0388ba6` with local changes. The Market Engine ran `node ./node_modules/vitest/vitest.mjs run src/spot/spot-paper-runtime.test.ts src/sessions/paper-session.test.ts --maxWorkers 1 --no-file-parallelism` with name filters covering the IOC, latched residual audit and adjacent guarded exit paths. The Dashboard ran `node ./node_modules/vitest/vitest.mjs run src/pages/TradingTerminal.test.tsx --maxWorkers 1 --no-file-parallelism -t 'requires confirmation for residual analysis'`. Market Engine, Dashboard and Shared Types ran `node ./node_modules/typescript/bin/tsc --noEmit` sequentially. No build, exchange request, session Start or rc.15 change ran.

## rc.15 PUMPUSDT pending exit and partial sizing

- The read-only ledger for `spot-20` shows one partial IOC buy of 1,335 PUMP for 5.10504 USDT. The 1.335 PUMP base fee left 1,333.665 PUMP. The original hard stop is pending. Scoped Binance `LOT_SIZE` permits quantities in steps of 1. The market-specific step is disabled. The 5 USDT `NOTIONAL` minimum applies to market orders. At 0.003575 USDT, public best-bid depth was 107,066 PUMP. The legal sell lot of 1,333 yielded 4.765475 USDT. rc.15 pricing returned `minNotional`. The independently checked Binance reference price and five-minute average also put that lot below 5 USDT. [Binance filters](https://developers.binance.com/en/docs/products/spot/filters) · [Scoped quote receipt](../tmp/rc15-pump-exit-review/quote-rejection.json)
- The 0.003751 tick fixture crosses 5 USDT at 5.000083 USDT gross. It leaves 0.665 PUMP, which qualifies for existing guarded dust accounting only after a valid sell. The operator session stayed in monitoring with retained exposure and no sell. No session control, ledger update, reset or build ran.
- Development caps Spot partial reductions and verifies the retained lot with the existing 20 bps stress and fee-inclusive quantity grid. Protective partials anchor to the lower of executable average and stop. Deadline drains still require a full legal exit. Current open rows expose the denied rule without changing the attribution of closed trades. Nine cases passed on base `0388ba6` with local changes via `node ./node_modules/vitest/vitest.mjs run src/spot/spot-paper-runtime.test.ts --maxWorkers 1 --no-file-parallelism` with focused name filters for limited profit/protection slices, PUMP pricing, latched REST recovery, breakeven/trailing and guarded dust. The Market Engine passed `node ./node_modules/typescript/bin/tsc --noEmit`.

## Standalone rc.15 guarded paper and recovery

- Recovered both original rc.14 markers using the documented local recovery CLI under Windows deny-write handles. The host matched the recorded owner, PID 9276 was absent, and an earlier exclusive open verified both databases and present journal files. The DB, WAL and SHM hashes matched before and after. Read-only integrity passed on the preserved evidence copies. Spot retained 3 open positions and 38 fills, 69.70718766 USDT cash, −1.19092534 USDT realized P&L and armed control. Futures retained 100 USDT, stopped control and zero open positions or receipts. [Recovery and reconciliation](../tmp/rc14-writer-evidence-20261231-162842/reconciliation.json)
- Standalone package verification passed all 1,448 files and native SQLite. The recovery command rejected a write-capable handle on the second copied ledger and left both markers in place. With the handle closed, it recovered both markers without changing the hashes of the six copied original files. The packaged backup succeeded. The first relocated smoke attempt rejected the copied ledger paths. After rebinding only the scratch copy, all 11 routes served and the expanded profile reported **RECOVERY REQUIRED**, three retained positions, zero session entries and no external requests. Shutdown closed both writers and the listener. It returned code 1 for intentionally retained exposure. [Smoke receipt](../tmp/rc14-writer-evidence-20261231-162842/rc15-smoke.json)
- Guarded buy caps snap down and short sell floors snap up. A raw book price outside the legal grid fails admission. Weighted average execution prices may fall between ticks. The complete ETHUSDT and ADAUSDT 108-minute paired holdout still produced three v2 intents, all denied after the configured 3 bps execution stress. No surviving setup failed due to price rounding. Slippage qualification, exit assumptions, risk and exposure limits are unchanged. [ETHUSDT replay](../tmp/activity-entry-followup/ETHUSDT-rc15-price-grid.json) · [ADAUSDT replay](../tmp/activity-entry-followup/ADAUSDT-rc15-price-grid.json)
- The same-day operator-authenticated brackets still passed the 24-hour rule. Refreshed public evidence supported all six 1× diagnostic scenarios for STRKUSDT, HOMEUSDT and ICNTUSDT. Initial margin ranged from 5.00892 to 5.2848 USDT. Modeled stressed loss ranged from 0.14588241195 to 0.16819542 USDT. The scoped manifest was copied to external expanded research state. The paper fee source remains the explicit standard estimate. No market Start, leverage promotion or live execution was tested. [Futures preflight](../tmp/rc15-futures-public/futures-directional-check.json)
- On Development base `0388ba6` with local changes, eight focused cases passed using `node ./node_modules/vitest/vitest.mjs run --maxWorkers 1 --no-file-parallelism` with recovery, price-grid, reconfirmation and Spot/Futures structural admission filters. Market Engine, Shared Types and Dashboard typechecked sequentially with `node ./node_modules/typescript/bin/tsc --noEmit`. Canonical dashboard preparation ran once after the previous receipt failed input verification. Production staging and the published `-Verify` passed. No session Start was sent and no Production or Demo exchange orders ran.

## Independent entry reconfirmation and Futures screen

The prior 71 price rejections used a hard limit fixed to the signal quote. The second depth calculation matches that limit and the replay applies the configured 3 bps execution stress to the matched quote. Small price improvements can still fail the stressed price bound. Development now discards an invalidated confirmation, including when the scanner sees a worse quote before submission, and waits for independently confirmed evidence. Spot and both Futures sides exercised the callback before capital reservation. An invalidated signal projects as abstention with no executable levels. The scanner may evaluate all seven strategies on newer evidence. No entry price band, replay adjustment, fee, funding, sizing or protection threshold changed.

The September 1, 2025 six-pair cohort was fixed before archive acquisition. Selection after the first UTC hour yielded ETHUSDT as the gainer and ADAUSDT as the loser. Each recorder tape supplied 180 initial and later depth pairs. The 70/30 out-of-sample slices contained 108 paired minutes in total. Across all seven strategies, baseline had three conditional intents, v1 had one, and v2 recovered two ETH setups for three total. Every intent breached the unchanged 3 bps stressed-price limit and all variants had zero fills. Eight separate 15m checkpoints used available 1m, 3m, 5m, 15m, 1h, 4h and 1d context and found zero conditional buys. The 1m simulator uses retrospective Spot trading rules and a 20 USDT research stake with 0.10% fees per leg. It evaluates independent confirmations, with no evidence of improved expectancy or actual 15m execution. A bounded per-symbol run retained the 2.5 GiB research headroom check. [Selection](../tmp/activity-entry-followup/independent-plan.json) · [ETH report](../tmp/activity-entry-followup/ETHUSDT-daily-scenario) · [ADA report](../tmp/activity-entry-followup/ADAUSDT-daily-scenario) · [Binance public archives](https://github.com/binance/binance-public-data) · [Recorder schema](https://docs.tardis.dev/downloadable-csv-files/data-types#book_snapshot_5)

Public Futures screening at 12:21:58 UTC covered 517 active USDT perpetuals with matching inputs. The existing conservative 1× public screen found 106 compatible; 57 also had an explicit cadence and 25 million USDT or more in daily turnover. The shortlist contained STARUSDT, COLLECTUSDT and STRKUSDT on the gainer side and BTWUSDT, HOMEUSDT and ICNTUSDT on the loser side. The operator refreshed the latter reviewed subset of STRK, HOME and ICNT with the existing read-only API key at 16:21 UTC. Each lowest bracket had a 5,000 USDT cap, zero cumulative maintenance adjustment and no account multiplier. Maintenance rates were 1% for STRK and 1.5% for HOME and ICNT. Account maker/taker rates were 0.02%/0.05% for each. The paper preflight uses the explicit standard estimate, which matched the numerical rates, and leaves verified fee freshness rules in place. [Public shortlist](../tmp/activity-entry-followup/futures-shortlist.json) · [Scoped operator evidence](../tmp/activity-entry-followup/reviewed-account.json) · [Binance Futures data](https://developers.binance.com/en/docs/catalog/core-trading-derivatives-trading-usd-s-m-futures/api/rest-api/market-data)

All six directional depth scenarios passed the 1× legal quantity and stressed loss checks with captured rules, mark, open interest and funding. The lowest tested initial margin was 5.002592 USDT and the highest was 5.238 USDT. Conservative stressed loss stayed between 0.1455917148 and 0.167475195 USDT. The scenarios use the widest existing strategy stop envelope, existing 100 bps Futures protection stress, a 0.10% guarded funding ceiling and the applicable one- or four-hour cadence. They create no plans or fill evidence. The reviewed three-contract manifest passed the runtime loader, simulated allocation and terms-expiry checks in a stopped temporary fixture and has no leverage-review promotions. [Directional checks](../tmp/activity-entry-followup/futures-directional-check.json) · [Manifest validation](../tmp/activity-entry-followup/futures-manifest-validation.json) · [Operator procedure](FUTURES_PAPER_RUNBOOK.md#configuration)

Seven focused cases passed on Development base `0388ba6` with local changes. `node ./node_modules/vitest/vitest.mjs run --maxWorkers 1 --no-file-parallelism` used `-t` filters for structural 3m, target direction and newer confirmation in `src/research/research.test.ts`, and revalidated structural Spot and Futures in the corresponding runtime tests. `node ./node_modules/typescript/bin/tsc --noEmit` passed sequentially in Market Engine and Shared Types. The PowerShell launcher parsed and rejected a request without the read-only opt-in. The operator console return verified all three scoped reads. `git diff --check` passed. No release, market session or change to rc.14 was made.

## Structural replay gates, independent coverage and PUMP settlement

**Original zero-fill diagnosis.** Of 135 baseline conditional Spot buys, 56 had no confirmed structural level ahead of entry, six had a buffered target at or behind entry and two had a stop outside the executable protective range. The four-ATR distance limit rejected none. All 702 held-out bars had later paired depth. Of the 71 revised intents, 68 breached the original signal limit after the modeled 3 bps price adjustment and three failed at the unadjusted best quote. No revised intent reached the net-reward or capital gate. All original observations were LOW_VOLATILITY. This narrows the planning issue to structural evidence coverage and valid protection. The execution blockage was the interaction between the price limit and modeled costs. Investigate that model against held-out executable quotes before drawing a live-performance conclusion. Preserve the existing live price guards and financial limits. [Gate receipt](../tmp/activity-structure-replay/paired-1798719259674.json) · [Focused raw-limit readback](../tmp/activity-structure-replay/focused-limit-gates-1798719409987.json) · [Structural-breakdown readback](../tmp/activity-structure-replay/focused-limit-gates-1798719483592.json)

**Independent cohort.** Predeclared four dates, six Spot symbols and an initial-hour turnover floor of 1 million USDT. After the ranking hour, the cohort retained three gainers and two losers. Empty directions were preserved. All 24 official minute archives were contiguous and hashed. The five selected windows each supplied 180 initial and later recorder-book pairs through 03:00 UTC, with 270 held-out pairs in aggregate. Three development files were bounded partial-day transfers and one was a range download. The queried three-hour coverage was verified by the recorder timestamps and exact closing-boundary pairs. Current public trading rules are explicit retrospective assumptions. All seven strategies used the original 70/30 split, 20 USDT model, 0.10% fees per leg and 3 bps execution stress. The baseline closed one Breakout trade for −0.043654377624 USDT net, paid 0.039672597624 USDT in fees and had worst-window drawdown of 0.099046385922 USDT. The revised variant had zero fills. It took 14 SMC intents, of which 12 breached the stressed limit and two failed the raw depth or lot gate. Breakout had no revised intents. The 1m held-out executable comparison remained predominantly low-volatility. The 20 paired 15m checkpoints covered bullish, bearish, sideways and low-volatility conditions and showed eight baseline and five revised conditional buys before modeled execution. These 15m checkpoints supply signal evidence and do not establish 15m settlement or expectancy. [Predeclared cohort](../tmp/activity-evidence-followup/independent-plan.json) · [Independent replay and evidence](../tmp/activity-evidence-followup/independent-replay.json) · [Binance public archives](https://github.com/binance/binance-public-data) · [Recorder data format](https://docs.tardis.dev/downloadable-csv-files/data-types#book_snapshot_5)

**Candle-only volatile supplement.** The fixed August 5–6, 2024 stress sample selected ETHUSDT after a −6.03% first hour with 338.1 million USDT turnover and SOLUSDT after a +7.05% hour with 89.9 million USDT turnover on the following day. Official contiguous minute bars supplied 1m, 3m, 5m and 15m activity. The existing classifier found 25 HIGH_VOLATILITY 15m bars and seven HIGH_VOLATILITY 5m bars after selection, alongside bullish, bearish and sideways regimes. This separate sample establishes regime coverage only. It made no fill or expectancy claims. [Storm date context](https://ca.finance.yahoo.com/news/bitcoin-falls-5-69-58-160752612.html) · [Predeclared stress scope](../tmp/activity-evidence-followup/volatile-plan.json) · [Candle and regime evidence](../tmp/activity-evidence-followup/volatile-regimes.json)

**rc.14 PUMPUSDT position 15.** The original buy was 3,303 PUMP at 0.003633, with 3.303 PUMP base fee. The simulated partial TP sold 1,649 at 0.003668 at 11:51:50.321 UTC. The durable breakeven record moved SL from 0.0035984865 to 0.003651 at 11:51:51.334 UTC. No trailing adjustment occurred. Final TP sold 1,650 at 0.003699 at 12:02:24.437 UTC. The fills used recorded WebSocket executable depth. The position retained 0.697 PUMP below the tradable lot and settled +0.13993111 USDT. Fees were 0.024151689 USDT in quote equivalent across all legs. The follow-up used GET projections only. [Lifecycle receipts](../tmp/activity-evidence-followup/pump-settlement-receipt.json)

**Futures gate.** The expanded runtime reports Futures stopped. Its state has no reviewed manifest. The matching local XAUTUSDT review is from December 23, 2026 and exceeds the 24-hour gate. Public funding and futures market data cannot certify the required account-specific leverage bracket. A new reviewed symbol-specific bracket, margin terms, applicable fee source and funding cadence are required for a separately approved combined paper session. Futures Demo and live trading remain gated. [Binance signed bracket API](https://developers.binance.com/en/docs/catalog/core-trading-derivatives-trading-usd-s-m-futures/api/rest-api/account#notional-and-leverage-brackets-user_data) · [Development manifest schema](FUTURES_PAPER_RUNBOOK.md#configuration)

**Verification.** The Market Engine passed `node ./node_modules/typescript/bin/tsc --noEmit` on Development base `0388ba6` with the diagnostic changes. The historical gate analysis used the matching replay inputs and preserved the outcomes. Current scope added no strategy thresholds or financial changes. No test suite, build, package, exchange order or live session control ran.

## High-activity discovery and structural guarded entries

Development uses the rc.14 audit as prior evidence. Shared discovery alternates up and down movers without changing the market-data subscription limit. The structural paper policy requires a confirmed objective target and a conservative fee-adjusted reward-to-risk check at planning and settlement. Both products repeat fresh direction and depth checks immediately before entry. Ordinary approvals, financial loss limits and recovered positions keep their existing behavior. Futures remains subject to reviewed contract, fee, funding and margin evidence with the prior leverage gates.

**Focused verification on `0388ba6` with local changes.** Twelve cases passed using `node ./node_modules/vitest/vitest.mjs run --maxWorkers 1 --no-file-parallelism` across `market-activity.test.ts`, `research.test.ts`, `momentum-surge.test.ts`, `spot-paper-runtime.test.ts` and `futures-paper-runtime.test.ts`, with name filters for the new policy, position protection, bounded screening and replay. The Spot and both Futures fixtures showed that a failed final check left capital unreserved, while a later confirmed fixture could persist its structural target. Existing guarded Futures slices still persisted and protected the remaining position. `node ./node_modules/typescript/bin/tsc --noEmit` passed sequentially in Market Engine, Dashboard and Shared Types. Fixture corrections covered simulated sample cadence, directional surge price tiers and an actual out-of-band entry price. No build, package, exchange call or operator-state access occurred.

**Matched held-out comparison.** All 13 original depth archive, report and dataset hashes matched. Each strategy and policy used the same 70/30 split, 702 held-out closed 1m bars, 20 USDT modeled capital, 0.10% taker estimate per leg and 3 bps extra slippage. Both variants could use a genuine later archived book at least 250 ms after the first sample and within the same confirmation window. All 702 held-out bars had the paired sample. Revised entries applied their live direction, drift and net-reward checks to that later quote. Exits used the existing sampled-depth model. Both variants evaluated the same windows with no individual outcome tuning.

| Strategy | Baseline conditional buys / closes | Baseline net USDT | Baseline expectancy | Worst baseline window drawdown | Revised conditional buys / closes |
| --- | ---: | ---: | ---: | ---: | ---: |
| Trend Following | 0 / 0 | 0 | Unavailable | No exposure | 0 / 0 |
| Mean Reversion | 0 / 0 | 0 | Unavailable | No exposure | 0 / 0 |
| Breakout | 29 / 3 | −0.052967131232 | −0.0176557104 | 0.087104025863 | 1 / 0 |
| Momentum | 0 / 0 | 0 | Unavailable | No exposure | 0 / 0 |
| Volatility Expansion | 0 / 0 | 0 | Unavailable | No exposure | 0 / 0 |
| SMC | 106 / 0 | 0 | Unavailable | No exposure | 70 / 0 |
| Momentum Surge | 0 / 0 | 0 | Unavailable | No exposure | 0 / 0 |

All held-out observations were classified LOW_VOLATILITY. The revised variant opened no positions, so its zero net and zero fees or drawdown provide no expectancy estimate. Baseline Breakout paid 0.119200478502 USDT in modeled fees. The earlier audit and initial comparison used a next-minute execution sample. Their Breakout and SMC counts cannot be combined with this same-confirmation comparison. This comparison covers strategy and admission changes on individual Spot tapes. A synchronized, multi-instrument 15m holdout is still needed to measure market-wide ranking, regime diversity, operational Futures performance and the full position-management path. [Reproduction script](../tmp/activity-structure-replay/compare.mjs) · [Verified paired receipt](../tmp/activity-structure-replay/paired-1798718569841.json)

## rc.14 running trading performance audit

At `2026-12-31T11:36:07.197Z`, supervised expanded paper session `7c1c695c-2e58-43ca-93f9-5c20c955f804` had five entries, two open Spot longs (PUMPUSDT Momentum and ENAUSDT SMC), and three closed losses totaling **−0.43119450 USDT**. The API served the rc.14 asset `index-BYsKK2_T.js`. Only loopback GET projections and archived catalogue receipts were read. No ledger, control, position, release or setting was changed.

| Settled Spot long | Entry UTC and decision | SL / TP | Exit UTC and trigger | Net USDT |
| --- | --- | --- | --- | ---: |
| TAOUSDT #14 · Breakout v1 | 10:46:41.552 at 157.6. The 10:45 closed price of 157.3 cleared 157.2 with 1.18× relative volume. | 155.7088 / 161.3824 | 11:00:06.863 at 155.7. Hard stop-loss. | −0.17199320 |
| TAOUSDT #16 · Momentum v1 | 11:01:18.859 at 155.4. The 11:00 candle showed +161.81 bps five-bar return, 2.06× relative volume and +0.4894 book imbalance. The fill was about 102 bps below the confirming close of 157.0 after an upper-wick rejection. | 153.9237 / 158.1972 | 11:30:17.150 at 155.2. The 11:30 closed five-bar return turned −57.66 bps, failing the continuation rule while the bid was above SL. No qualifying structure exit or adverse news was recorded. | −0.04292592 |
| STRKUSDT #17 · Volatility Expansion v1 | 11:09:43.054 at 0.08236. The 11:00 candle had 242.37 bps ATR, RSI 56.38, rising EMA and +438.82 bps five-bar return. Relative volume was 0.72×. The primary structure was bearish and priced in premium. | 0.08104224 / 0.08499552 | 11:15:10.362 at 0.08104. Hard stop-loss. | −0.21627538 |

All three primary regimes were SIDEWAYS. The four-hour and one-hour directional vote was unavailable in each case, including the second TAO entry where both context frames existed with undetermined direction. The entries received no in-scope news credit or eligible 15m held-out performance. The first TAO had a bullish BOS. STRK had SMC context but its entry rule accepts an ATR band plus directional inputs independent of relative-volume confirmation. The accepted STRK signal used a 15m confirmation that was 9m 43s old. Its market evaluation was 367 ms old at fill. This distinguishes an older setup from an out-of-date execution book.

All six entry and exit fills matched their first executable WebSocket level with enough quantity. Entry spreads were 6.35, 6.44 and 1.21 bps for TAO #14, TAO #16 and STRK respectively. Each settled position had one legal exit lot. Buy fees were paid in base in the simulation, sell fees in USDT. Quote-equivalent fees totaled **0.071584592 USDT**. Sold quantities were 0.076, 0.0771 and 145.55, leaving 0.0000239 TAO, 0.0000228 TAO and 0.0043 STRK below their respective lot steps. Settlement uses 35.594492 USDT sale proceeds, minus 35.990092 USDT spent and 0.03559450 USDT quote sell fees. The base fee is already reflected in sellable quantity.

**Profit management.** At the cutoff, the settled fills and retained open-position evidence showed zero partial take-profits, zero breakeven stop changes and zero trailing stop changes. All five audited stops matched the original stops. The one-risk-unit slice needed bids of 159.5, 156.9 and 0.08368 for the three settled positions after tick rounding. The highest retained bids during those positions were 157.8, 155.8 and 0.08235 respectively. PUMP and ENA also stayed below their slice triggers in the available observations. Structure reviews returned either unavailable context or no adjustment. Sampled book checkpoints do not reconstruct a continuous bid path. Neither a missed executable TP nor a premature exit was proven. The Momentum close was the only strategy invalidation. The post-exit sampled bids through the cutoff remained below all three targets.

**Watchlist semantics.** TAOUSDT 155.7088 and 161.3824 were exactly the first Spot long's stop and target. The runtime emits a `SELL` action for an open position and places the persisted stop in both the trigger and stop fields. The dashboard's Direction heading makes the action ambiguous. The position itself was LONG. No short entry or inverted TP/SL was observed.

**Independent historical comparison.** Verified all 13 frozen report, archive and dataset identities. Used the saved six-strategy v1 results and ran fixed Momentum Surge v1 with its 10%/20%/30% defaults through all 13 of the same depth-backed Spot windows. This reused the original 70/30 chronology, 702 held-out 1m observations, 20 USDT simulation, 0.10% estimated taker fees per leg and 3 bps adverse slippage. No threshold tuning or report promotion. The replay excluded runtime 15m and multi-timeframe parity and assessed no Futures performance.

| Strategy | Held-out closes | Closed net USDT | Expectancy per close | Worst window drawdown |
| --- | ---: | ---: | ---: | ---: |
| Trend Following | 0 | 0 | Unavailable | No closed sample |
| Mean Reversion | 0 | 0 | Unavailable | No closed sample |
| Breakout | 4 | +0.237298633023 | +0.059324658256 | 0.130415395793 |
| Momentum | 0 | 0 | Unavailable | No closed sample |
| Volatility Expansion | 0 | 0 | Unavailable | No closed sample |
| SMC | 20 | −1.091238392564 | −0.054561919628 | 0.300698753485 |
| Momentum Surge | 0 | 0 | Unavailable | No closed sample |

SMC also had one unresolved simulation with booked entry costs. Including those costs gives −1.111101949844 USDT. Surge produced no closed or unresolved positions in training or holdout. Breakout's four profitable-in-aggregate closes cannot establish a reliable 15m expectation. The other zero-close strategies provide no return estimate.

**Next research.** Predeclare independent windows with recorded executable 15m evidence and causal 1h/4h confirmation. Measure entry-wide price displacement from the confirming bar and the breakout cushion against spread and costs. Compare the existing first-sign-change Momentum exit with confirmed structural or multi-bar invalidation under the same hard SL. Compare fixed targets against liquidity- and structure-aware targets and track net adverse/favorable excursions and legal partial eligibility. Separate Volatility Expansion's permissive ATR-band behavior from actual rising ATR, relative volume and structure context. Add clear action versus position labels in a future scoped UI change. No strategy, capital, promotion or risk rule was changed.

[Scoped loopback snapshot](../tmp/rc14-performance-audit/session-1798716967197.json) · [Timed fill and decision receipts](../tmp/rc14-performance-audit/anchored-1798716988184.json) · [Archived quote checkpoints](../tmp/rc14-performance-audit/catalogue-checkpoints-1798716967197.json) · [Seven-strategy comparison](../tmp/rc14-performance-audit/heldout-1798717069758.json)

## rc.14 market evidence and scanner activity

**Read-only rc.13 findings.** The original window had 23 common missing-evidence observations across seven strategies (161 Timeline decisions) and 30 additional Surge input abstentions. rc.13 combined candle readiness, contiguity and executable depth in those reasons. Recent session samples included cold candidates with 15m and daily context but no 1m context, and enrolled candidates where 1m price-action context existed without a usable Surge window. A cached context summary is insufficient to prove a fresh 45-bar minute series and a post-close book. Exact attribution of every original abstention is unavailable.

**Confirmed source defects.** Cold 15m candidates could use their first context request on daily candles and move on before requesting the 1m history needed for the 1m, 5m and 15m Surge windows. A present but stale or invalid shared book could suppress idle REST depth, and a depth sample taken before candle and derivatives warmup could age out. A six-page flat pass could keep detailing the same two pages because page advance and detailed selection shared a fixed three-tick phase. Spot feed retirement deletes that feed and local samples. It does not clear the shared candle cache. The bounded cache could still evict frequently used series because reuse did not refresh eviction order.

**Offline verification on `0388ba6` with local changes.** Engine Vitest with `--maxWorkers 1 --no-file-parallelism` passed ten filtered cases in `binance-market-intelligence.test.ts`, `technical-indicators.test.ts` and `research.test.ts`. They cover 1m and 15m warmup, 5m and higher context, fresh post-warmup depth, incomplete-window retry, eight-series reuse, six-page coverage, and related recovery and causal evidence. `node ./node_modules/typescript/bin/tsc --noEmit` passed in Market Engine. Home's focused component test and Dashboard typecheck are recorded below from the unchanged panel implementation.

**Package verification.** The canonical script built Vite once and independently verified `build-irkQhg`. Windows `tsx` stopped before compilation at `uv_os_get_passwd`. Node 24's TypeScript loader ran the existing preparation and staging scripts. Staged `0.1.0-rc.14` once and verified its 1,443 files and native SQLite with `Start-Arbix.ps1 -Verify`. Manifest SHA-256 is `58274a2de21433a9f5df9f03b61d17f1f736ee8ef014e6241f56eba0331427f0`. An offline packaged fixture observed all seven strategy evaluations using fresh 1m and 15m history and a post-warmup depth read. Verified scanner labels in the shipped JS, the live lock and the absence of development loaders. No exchange requests or market session ran. Active rc.14 RSS, live-market coverage gains and entry outcomes remain unmeasured. [Operator procedure](CURRENT_HANDOFF.md#standalone-rc14-market-evidence-and-home-scanner-activity)

## rc.13 running session and scanner activity

On December 31, 2026, loopback GETs of the rc.13 terminal, research, session Timeline, admission journal and health showed advancing screen and strategy timestamps. At `10:22:05Z`, 75 of 136 eligible rows were screened in the current pass. The session's retained Timeline covered 148 distinct screened identifiers across prior passes (31 Spot and 117 Futures) and detailed strategy records for 29 instruments. It recorded no shortlist events and no admission records for the session. Total discovered catalogue membership is unavailable through these read-only projections. The health snapshot carried 541 Spot and 517 Futures ticker rows. Ticker counts and eligibility are separate measures.

The six original strategies had 73 recorded decisions apiece, 50 for unmet technical entry conditions and 23 for unavailable closed-candle or executable-book evidence. Momentum Surge had 75 recorded decisions, with 30 missing contiguous 1m or depth evidence, 23 missing closed candles or executable books, and 22 failing directional confirmation and execution-quality checks. The 513 Timeline decisions were all abstentions. These are deduplicated Timeline records. The review found no order submission attempt, so it could not establish a fee, sizing, or risk rejection.

At `10:25:55Z`, the session was RUNNING with zero entries and a completed scanner cycle at `10:25:53.102Z`, at 75 of 139 eligible rows. Idle Spot recovery had rotated through several instruments and produced new observations. The final watchlist observation was ENAUSDT at `10:25:55.127Z`. The running flat session reported market-ready, which requires at least one fresh Spot book. Per-socket subscription and freshness timestamps were unavailable. Futures decisions were recorded while the Futures executor was stopped. Federal Reserve, NVIDIA and AWS checks completed, SEC and Ethereum Foundation feeds reported connectivity failures, and zero events or measured reactions were available. The engine sampled 38.6% host CPU, 2.99 GiB available of 11.68 GiB, and 230.1 MiB process RSS. The inspection used local read-only projections and writer ownership metadata. It did not open either SQLite database or send a control request.

**Development verification on `0388ba6` with local changes.** `node ./node_modules/vitest/vitest.mjs run --maxWorkers 1 --no-file-parallelism` passed `src/research/research.test.ts -t 'counts screened instruments and all seven scanner abstentions'` in Market Engine and `src/pages/TradingTerminal.test.tsx -t 'shows scanner progress'` in Dashboard. The first dashboard test queried for a named landmark that `SectionCard` does not expose. Selecting the card through its heading corrected the test. `node ./node_modules/typescript/bin/tsc --noEmit` passed in both applications. The scanner counts use bounded memory and the existing terminal response. No bundle or running state was changed.

## rc.13 continuous recovery and strategy audit

**Incident evidence.** A read-only rc.12 endpoint returned `SAFE_TO_EXIT` with `Paper preflight timed out waiting for fresh market data`, zero entries and zero exposure. A separate retained timeline shows PUMP/USDT stale while connected, then close 1006 and the single replacement attempt. Source inspection identifies the deterministic session exit paths and absence of proactive preflight recovery. It cannot identify the exchange or network cause of each individual failed handshake. The five-entry rejection was reproduced from the expanded profile default and revision-zero Settings. No settings or ledger mutations were sent to rc.12. [Read-only receipt](../tmp/rc13-reliability-acceptance/rc12-session-observation.json)

**Focused verification on `0388ba6` with local changes.** Ten distinct Market Engine cases passed across `paper-session.test.ts`, `orderbook-adapter-shutdown.test.ts`, `binance-public-cooldown.test.ts`, `futures-paper-runtime.test.ts` and `spot-paper-runtime.test.ts`. These cover repeated waiting past the old deadline, recovery with exposure, resumed admission, ten and unlimited entries, the combined concurrent cap, socket reconnect and depth sequence, longer `Retry-After`, Futures backoff and missing catalogue recovery, Spot feed ownership and operator pause. The Dashboard test `shows waiting and reconnecting` passed. Shared Types, Market Engine and Dashboard passed `tsc --noEmit`. Vitest ran with `--maxWorkers 1 --no-file-parallelism` and case filters. The first run exposed a misplaced connection-grace assignment and a fixture that ended before its second backoff interval. Both were corrected and their cases passed. [Binance public REST limits](https://developers.binance.com/en/docs/products/spot/rest-api#limits)

**Package verification.** The canonical stager built `build-jpyJWt` once and independently verified the dashboard receipt before staging rc.13. `Start-Arbix.ps1 -Verify` passed all 1,443 files and native SQLite. Manifest SHA-256 is `b4fe269bad35fdf713d94b632afd682533696de0437dbfac589a443c7ffa0363`. The packaged code verified 100 USDT allocations, the 200 USDT cap and retained historical P&L on isolated expanded backup copies. A deterministic packaged session verified waiting, rotation, reconnecting and ten-entry configuration with no exchange calls. Existing ledgers, state, release and listener were preserved. [Package receipt](../tmp/rc13-reliability-acceptance/publication-receipt.json)

### Seven-strategy reachability and exits

Continuous guarded scanning uses product-qualified 15m closed candles with cached 1D, 4H and 1H context. A bounded detail pass alternates held instruments, enrolled candidates and broad discovery. Fresh executable depth and the existing volume, fees, risk, news and higher-timeframe checks apply. Thin or expired cache coverage can block a valid market pattern, especially when recent detail is required for an unenrolled symbol. Standard and historical replay paths use 1m, so five bars mean 75 minutes in a guarded 15m session and five minutes in the independent holdout. Spot SELL is inventory-only. Futures uses its own LONG and SHORT evidence and is parked without reviewed terms. No Futures held-out statistics were found.

| Strategy | Entry, continuation and fixed SL/TP in bps | Independent 1m holdout |
| --- | --- | --- |
| Trend Following | Trend regime, EMA slope and price on the correct side. Continuation tests the EMA side alone. 100/200. | 702 technical abstentions, zero closes |
| Mean Reversion | Sideways regime, RSI extreme and extension from SMA. The SMA or a regime change can end a trade before its fixed target. 80/125. | 702 technical abstentions, zero closes |
| Breakout | Close through the prior range with relative volume ≥1. Directional EMA slope is required for continuation, so a valid range break can invalidate early. 120/240. | 29 BUY, 23 inventory-only SELL. Four closes, +0.237298633023 net, +0.059324658256 expectancy, 0.130415395793 worst-window drawdown, 0.159189559227 modeled fees |
| Momentum | Five-bar return, relative volume and same-direction book imbalance. A return reversal exits. 95/180. | 702 technical abstentions, zero closes |
| Volatility Expansion | ATR band, RSI, slope and return must align. ATR outside the holding band or slope reversal exits. 160/320. | 702 technical abstentions, zero closes |
| SMC | Confirmed break, sweep or zone with compatible structure and dealing range. Opposing structure or event exits. 120/230. | 106 BUY, 58 inventory-only SELL. Twenty closes, −1.091238392564 closed net, −0.054561919628 closed expectancy, 0.300698753485 worst-window drawdown. Modeled fees 0.808908325324 including one still-open simulation |
| Momentum Surge | Contiguous closed 1m/5m/15m moves, volume, turnover and tested depth. A closed-minute reversal ends its replay holding. 160/320 in replay. | No independent holdout. Conditional research and replay are reachable. Guarded and approved entry intentionally exclude it |

All 13 original holdout source hashes matched. The reports model 0.10% quote-equivalent fee per leg and 3 bps adverse slippage on sampled depth. SMC raw held-out net including the unresolved simulation's booked entry cost was −1.111101949844 USDT. These reports do not establish true account fee or token-rounding parity. No zero-close strategy has an estimable expectancy. Fixture reachability exists for the six original rules. Their frequent abstentions in the recorded sample cannot establish an unreachable rule or justify lowering thresholds.

For newly managed guarded positions, full SL/TP, pending exit, holding deadline and financial safety take precedence over optional management. Partial TP is one shot at one original stop-risk unit and up to half the position. Executable depth, fees, lot step and minimum notional must support both reduction and remainder. Breakeven applies from reconciled remaining costs after a slice. Trailing only tightens with fresh structural context. An opposing post-entry BOS/CHOCH needs supporting 1h or 4h context for the management exit. Lower capital per order, lot filters and modest fixed targets can make the slice or modeled breakeven unavailable. Legacy positions without the durable progress record retain their original management. Audit findings require independent research before changing any strategy, thresholds or readiness status.

## Standalone rc.12 expanded guarded research

**Reconciliation PASS.** SQLite integrity passed on byte-matched copies of both stopped rc.11 ledgers. The latest session (`6be50020-7ab0-4166-8d7d-ea0c5d02098f`) settled four Spot positions for −0.27308468 USDT net and 0.069219937 USDT fee-equivalent. ENJ and two ENA positions hit hard SL. PUMP closed by session drain at `2026-12-31T06:06:22.715Z`. Futures had no fills, funding or exposure. rc.11 Spot cash was 19.37888334 USDT, cumulative net −0.62111666 USDT, and cumulative fee-equivalent 0.2368602244 USDT. Both controls were stopped and neither ledger had a live writer marker. The original file hashes were identical after verification and backup. [Migration receipt](../tmp/rc12-consolidated-acceptance/migration-receipt.json)

**Isolated migration and rollback PASS.** The staged pair retained hashes of every original position, all 22 Spot fills, all fill evidence and all checked session, decision, policy and monthly lock records. Both copied original ledgers reopened under the rc.11 packaged runtime. The new pair reopened under rc.12 with one +80 USDT contribution per product, 99.37888334 USDT Spot cash and 100 USDT Futures margin. Realized P&L, historical equity, zero reserves, original drawdown and 1.37888334 USDT remaining portfolio loss headroom reconciled. The packaged expanded backup succeeded under `standalone/state/backups/backup-expanded-guarded-research-20261231063435622-Q7RncK`. The original release and original research state remain the rollback pair.

**Focused source checks PASS on `dd6f591` with local changes.** Market Engine passed the selected expanded leverage, capital isolation, profit-slice and portfolio binding regressions. The final focused run below passed all four cases, covering both Futures sides, fixed stressed loss at 1×/2×/3×/5×, stale open interest, missing approval, fail-closed capital migration, and session-filtered profit-management pagination without duplicate settlement. Shared Types, Market Engine and Dashboard passed `node ./node_modules/typescript/bin/tsc --noEmit`. Earlier Momentum Surge and pause tests remain recorded below.

```powershell
node ./node_modules/vitest/vitest.mjs run --maxWorkers 1 --no-file-parallelism src/portfolio/expanded-paper-research.test.ts src/portfolio/paper-decision-timeline.test.ts -t 'expanded.paper|expanded capital|durable profit-management'
```

**Package PASS.** The existing dashboard receipt reported stale inputs. The `tsx` launcher hit the Windows user lookup error, so the existing Development-only Node loader ran the canonical prepare command, then `--verify`, then `stage-production.ts 0.1.0-rc.12`. The only build was `build-oG8zSH`. `Start-Arbix.ps1 -Verify` passed for all 1,442 files and native SQLite. Manifest SHA-256 is `aec11fd87d3a0918396ba9700d493dbde16e55d5ff1f8f8996e69a68ad2f452b`. Packaged plain Node served all eleven route shells and referenced assets on port 5173. The stopped API showed both wallets, seven strategy definitions, contribution receipts and four session-scoped settlements. A deny-network guard observed no exchange call. Graceful supervisor shutdown returned code 0 and released the port and writer markers. [Package receipt](../tmp/rc12-consolidated-acceptance/publication-receipt.json)

**Not observed.** A supervised rc.12 market session, actual accepted higher Futures leverage, Futures Demo, new native protection replacement and populated Production execution. No fresh reviewed Futures terms are in the prepared expanded state. Live execution remains locked. No market Start was sent.

## Momentum Surge and paper entry pause

**Offline PASS** on Development base `25badca` with local changes. From `apps/market-engine`, ran the focused serial filter below. From `apps/dashboard`, used the same Vitest worker options on `src/pages/TradingTerminal.test.tsx`, first with `-t 'pauses and resumes|labels continuous|configured replay'`, then with `-t 'renders Momentum Surge'`. Shared Types, Market Engine and Dashboard passed `node ./node_modules/typescript/bin/tsc --noEmit` sequentially.

```powershell
node ./node_modules/vitest/vitest.mjs run --maxWorkers 1 --no-file-parallelism src/research/momentum-surge.test.ts src/research/research.test.ts src/sessions/paper-session.test.ts src/spot/spot-paper-runtime.test.ts -t 'surge|exact closed|upside and downside|pauses entry|entries are paused|reopened monitoring|six fixed|causal'
```

All 13 engine and four dashboard cases passed. Fixtures cover exact thresholds, larger custom tiers, all three windows, wick-only moves, low volume and turnover, exhaustion, thin books, spread, slippage, stale or pre-confirmation depth, and independent product directions. The held-out replay needed the next executable book to fill. The workspace kept surge output outside paper admission and the dashboard rendered all seven strategy definitions. API tests held both product positions open while pausing, retained the pause after a failed resume, and kept the original timer. A Spot SQLite fixture settled its existing position by take-profit while the session remained paused. The endpoint retained loopback and same-origin checks. No exchange request, application launch or build ran. Public-market evidence and release verification remain open. The running rc.11 session and its state were outside the work.

## Advanced paper position management

**Offline PASS** on Development base `25badca` with local changes. Ran the following from `apps/market-engine`.

```powershell
node ./node_modules/vitest/vitest.mjs run --maxWorkers 1 --no-file-parallelism src/spot/spot-paper-runtime.test.ts src/futures/futures-paper-runtime.test.ts src/sessions/binance-execution.test.ts src/research/research.test.ts -t 'profit slice|prices Spot breakeven|protection replacement|causal SMC|partial hard-stop|disconnected Spot position|latched Spot partial exit|management deadline|deduplicated partial reduce-only|SHORT mark and ask|public REST recovery|same-product evidence'
node ./node_modules/typescript/bin/tsc --noEmit
```

The 17 selected tests passed. They cover partial fills, duplicate prevention, retained quantity and basis, quote and base fee rounding, zero realizable value for dust, minimum notional, long and short breakeven, monotonic trailing, confirmation-time structure, disconnect and REST protection, restart reconciliation and existing management deadlines. Native Spot and Futures fixtures prove that an unverified replacement performs only reads, keeps accepted IDs and retains the recovery latch when reconciliation is ambiguous. Binance documents that Spot cancel-replace can cancel the old order while the new order fails. That operation is excluded from the protection path. [Binance Spot trade API](https://developers.binance.com/en/docs/catalog/core-trading-spot-trading/api/rest-api/trade)

The management policy uses a one-risk-unit trigger and one optional slice of at most half the initial position. The remainder must have a legal exit size under reviewed rules. Modeled breakeven includes remaining cost basis or allocated Futures entry fees, booked Futures funding debits, projected exit fees, rounding and 20 bps of adverse execution. Realized breakeven depends on executable depth when the stop fires. The audit records applied changes, fills and changed structure verdicts. Fixture settlement is separate from operational market acceptance. Live replacement, real-market validation and standalone packaging remain open. No session, exchange request, orders or application build ran. rc.11 was outside verification.

## Standalone rc.11 duration controls and concurrent execution

**Package PASS on Development base `25badca` with local changes.** `prepare-dashboard.ts --verify` reused `build-1ePJb1`. Ran `stage-production.ts 0.1.0-rc.11` once through the existing scratch Node loader used for rc.10 packaging. `Start-Arbix.ps1 -Verify` passed all 1,439 files and native SQLite on ABI 137. Manifest SHA-256 is `10c53ca0e9e986d867f8d6d362d899c71b15523e23e8784e22be436b00db21ae`. Live trading is locked. [Publication and policy receipt](../tmp/rc11-acceptance/publication-receipt.json)

**Isolated packaged workflow PASS.** Ran `node ./tmp/rc11-acceptance/check-packaged.mjs` against the staged release, using the transpiled executors, fixture depth and a Chromium browser that received packaged assets and in-process API responses. Verified the 30, 60, 120 and Manual Stop controls. A stopped, flat Settings save imposed the 60-minute limit and clearing it restored all four options. Reopened audit receipts showed only the duration cap changed and the five-entry default remained. In the combined fixture, two Spot and two Futures positions coexisted with the five-second entry cooldown, 20 USDT allocation per product and USD 50 ceiling. Existing Spot monitoring stayed connected through idle rotation. The independent Spot stop closed one position. The three remaining positions, their protection and both latches survived fixture reopen. Both writers released. No browser Start, operator-ledger open, market request or new configuration, backup, or live order occurred. Earlier engine suites were not repeated. Operational market capacity remains unverified. [Acceptance receipt](../tmp/rc11-acceptance/acceptance-receipt.json)

## Continuous guarded paper duration and concurrent positions

**Offline PASS on Development base `bd8cf0b` with local changes.** Confirmed both limitations in installed rc.10 code. Ran `node ./node_modules/typescript/bin/tsc --noEmit` in Market Engine. Ran `node ./node_modules/vitest/vitest.mjs run --maxWorkers 1 --no-file-parallelism` with selected cases from `paper-session.test.ts`, `spot-paper-runtime.test.ts`, `futures-paper-runtime.test.ts` and `research.test.ts`. All 16 selected cases passed. They cover 30/60/120 minutes and manual Stop, the saved-cap and five-entry rules, shared cooldown and combined ten-position admission, continued bounded scanning while holding, preserved Spot subscriptions, independent Spot SL settlement, concurrent Futures isolated reservations, and existing management and reopen paths. Market capacity at the maximum position count remains unverified. No financial state, market session or installed release was changed. [Handoff](CURRENT_HANDOFF.md#continuous-guarded-paper-duration-and-positions)

## Standalone rc.10 Timeline and history

**Packaging PASS on Development base `bd8cf0b` with local changes.** `build-R9kHuC` had stale inputs. Ran the canonical `prepare-dashboard.ts` once and its `--verify` mode independently. Produced `build-1ePJb1` with artifact fingerprint `d7a46f977d2f42cada82f1edde85112bd25b2e7823722b31835cf3577abbf7c3`. The sandbox's Windows user lookup prevented `tsx` startup, so a scratch Node 24 loader invoked the same preparation and staging scripts. Staged `0.1.0-rc.10` once. The published `Start-Arbix.ps1 -Verify` passed all 1,439 files and native SQLite on Node ABI 137. Manifest SHA-256 is `59366d8c859369c54c8518c1efc58d15f38092b0bc8cc3e23f94a00e6635ff05`. The manifest has live trading disabled and ships neither developer tooling nor order-capable entry points. [Publication receipt](../tmp/rc10-acceptance/publication-receipt.json)

**Isolated evidence PASS.** Opened copies of the saved rc.9 backup and the ordinary Spot ledger through packaged code. The ordinary Spot audit migration applied. The eligible history contained 12 fills, 10 admissions and six closed positions, and the copied financial rows were identical after verification. Two labeled test session UUIDs with the same timestamp remained distinct after reopen and supported isolated filtering. Chromium received the packaged assets and real copied-ledger API responses via request interception. It rendered strategy settlements and Dhaka `05:04:05 AM GMT+6` with the original `2026-12-30T23:04:05.000Z`, then honored a saved UTC/24-hour override on reload. All 14 browser requests were intercepted GETs. Both copied SQLite writer markers released. The original backup inventory and checked stable files were unchanged. Port 5173 stayed with the existing listener. No market session, orders, original writer access or launch against operator state. [Acceptance receipt](../tmp/rc10-acceptance/acceptance-receipt.json)

## Decision Timeline sessions, evidence and held-out snapshot

**Offline PASS on Development base `bd8cf0b` with local changes.** With `node ./node_modules/vitest/vitest.mjs run --maxWorkers 1 --no-file-parallelism`, 12 selected cases across `paper-decision-timeline.test.ts`, `paper-session.test.ts`, `spot-paper-runtime.test.ts`, `futures-paper-runtime.test.ts`, `shadow-session.test.ts` and `research.test.ts` passed. They cover same-millisecond session separation, SQLite readback, filters, retention, Spot and Futures entry receipts, partial-exit deduplication, settled Decimal expectancy and drawdown, causal evidence, cancellation receipts and recovery after an audit failure. One filtered Dashboard case in `TradingTerminal.test.tsx` passed with Dhaka AM/PM, raw UTC, exit labels, UUID filters and the strategy settlement table. Both affected packages passed `node ./node_modules/typescript/bin/tsc --noEmit`. `git diff --check` passed.

**Recorded input PASS.** The validation builder read the predeclared `tmp/guarded-spot-holdout-20261223` campaign and the normal loader reopened `tmp/timeline-held-out-20261231/validation-index.json`. It preserved 13 recorded historical windows, 24 instrument-strategy scopes and separate shadow evidence. The largest held-out group has six closes. Snapshot SHA-256 is `a8263e18e01e289c7b04a42cb85273f81e061cc4e8d8d7852b107c7de82c8382`. Source reports were preserved. No app, exchange session, order, promotion or release build ran. [Research review](RESEARCH_WORKSPACE.md#frozen-held-out-validation-snapshot)

## Spot Production source preparation and product isolation

**Offline PASS on Development base `bd8cf0b` with local changes.** The Market Engine ran ten cases across `spot-production-runtime.test.ts`, `binance-execution.test.ts`, `research.test.ts` and `binance-market-intelligence.test.ts`. The selection verified the live gate before storage, credential or order access, scoped credential resolution, exact simulated available balance and cash reconciliation, unknown orders, combined exposure and position limits, duplicate reservation protection, deadlines absent from the Spot cycle and protected disable and restart. Product tests checked independent Spot/Futures economics, previous derivatives expiry and reuse of one shared mark/index sample without extra premium index or depth requests. Dashboard `BinanceMarkets.test.tsx -t 'ticker provenance'` passed one selected case. Both package typechecks passed. Used the existing Node Vitest runner with `--maxWorkers 1 --no-file-parallelism` and `node ./node_modules/typescript/bin/tsc --noEmit` in each package.

The two directly affected Spot cycle and launch-lock cases passed again after tightening the final strategy recheck and server deny path. Both affected typechecks and `git diff --check` passed on the final source.

**Not observed.** No Production authenticated read, exchange submission, supervised or repeated Testnet session, dashboard build, release staging or existing financial ledger write occurred. The new assembly was checked with in-memory fixtures and is absent from the running launcher graph. Production profitability, actual account and protective-order behavior, populated-state recovery and release operations remain open. [Current handoff](CURRENT_HANDOFF.md#spot-production-readiness-and-shared-market-intelligence)

## Spot Testnet inventory parsing and operator time

**Offline PASS on working tree based on `bd8cf0b`.** The reported HTTP 200 was a semantic inventory failure. Binance's documented `这是测试币` balance and `这是测试币456` symbol reproduce the old ASCII rejection. The Spot Testnet fixture now decodes both. It verifies a 24-place decimal, requires free and locked values, rejects duplicates and invalid identifiers, and confirms diagnostics expose the field and issue without embedding the rejected value. The PowerShell parser accepted the launcher with its field/issue allowlist. Existing GET-only, host-scope, signing and HTTP failure fixtures passed. [Binance Testnet changelog](https://github.com/binance/binance-spot-api-docs/blob/master/testnet/CHANGELOG.md#2025-12-18)

**Reporting PASS offline.** Coverage verifies Asia/Dhaka day and month rollover on receipt and close timestamps, separate UTC financial totals, an alternative zone's DST boundary, and invalid API timezone rejection. Two SQLite-backed fixtures verify that a Spot close after reopen invalidates the local reporting cache and that the Futures API groups a durable fee in the requested calendar. The dashboard verifies default Dhaka AM/PM, persistent UTC and 24-hour settings, system local selection, the existing terminal read, raw UTC timestamp attributes, timelines, session deadlines, chart structure and news.

Ran `node .\node_modules\vitest\vitest.mjs run` with `--maxWorkers 1 --no-file-parallelism`. `binance-private-rest.test.ts` and `paper-operator-settings.test.ts` passed 21 tests. Two filtered cases passed in `spot-paper-runtime.test.ts` and `futures-paper-runtime.test.ts`. `TradingTerminal.test.tsx` passed 29 tests after aligning timestamp assertions and two fixtures with the existing five-second idle refresh. The final filtered terminal, Markets and strategy timestamp check passed nine tests. Ran `node .\node_modules\typescript\bin\tsc --noEmit` serially in Market Engine and Dashboard. Both passed.

**Authenticated inventory PASS, operator-reported.** On 2026-12-30 at 16:09:17.218 UTC, the operator ran `.\scripts\Check-ArbixTestnet.ps1 -Product Spot`. The sanitized output reported 550 asset rows, zero open orders, zero positions, `acceptance: "inventory only"`, and `orderSubmissionAuthorized: false`. The agent saw only the sanitized output. Order testing and Production acceptance remain pending.

**Development browser PASS.** The canonical `prepare-dashboard.ts --verify` rejected the stale inputs. Ran the preparation once and verified `build-R9kHuC` with artifact fingerprint `71f2ee433e9cdeb64381a965076a78a66f6f6c09399b8441f9337687fcb8c004`. Ran `.\scripts\Start-Arbix.ps1 -Preview` and verified the served HTML, JavaScript and CSS byte for byte using Chromium. Confirmed all 11 sidebar headings, Dhaka 12-hour defaults, system local selection, persistence of UTC and 24-hour preferences across reload, and reporting headers on the existing read. One observed timestamp displayed as 10:10:39 PM in Dhaka and 16:10:39 UTC. Both views retained `2026-12-30T16:10:39.000Z`. Local calendar grouping remains covered by the SQLite-backed offline tests since the browser preview used demo data. The browser issued same-origin GETs only. The API stayed STOPPED without paper controls or ledger receipts. Enter closed the launcher with exit code 0 and its no-paper-ledger message. A subsequent loopback connection confirmed port 5173 was released. [Browser receipt](../tmp/operator-time-browser-20261230/browser-final-receipt.json)

## Spot Testnet signed inventory diagnostics

The operator reported successful public Spot Testnet ping and time checks. No authenticated HTTP status or Binance code survived the original generic failure. The Development probe now preserves sanitized endpoint, stage, category, HTTP status and numeric Binance error code across the masked PowerShell launcher. The Spot request scope stays GET-only on the documented Testnet host, with the original signer, 3,000 ms receive window and Spot inventory requirements.

The Market Engine typecheck and all 16 focused tests in `binance-private-rest.test.ts` passed. Fixtures covered HMAC verification over the transmitted query, the API key header, host and method restrictions, clock and authentication errors, ambiguous API key/IP/permission errors, rate limits, HTTP 200 parsing failures and network errors. A separate offline PowerShell launcher fixture verified masked input conversion and process-local transfer to Node using dummy data, then returned a simulated HTTP 401 and Binance `-2015` on `/api/v3/openOrders`. The console displayed the five allowed diagnostic fields, cleared the credential variables and saved no receipt. That simulated code does not identify the operator's earlier failure. Authenticated Testnet acceptance remains pending. No exchange orders, dashboard build or release packaging ran.

## Isolated Spot Testnet execution transport

The isolated launcher supports one manually authorized ETHUSDT IOC and native SELL OCO. Its Plan and Reconcile modes use GETs exclusively. It binds the account baseline to the isolated Testnet journal, derives owned base from matched exchange fills and commissions, and checks the cash delta against those same fills. Offline checks cover scoped Testnet credentials and URLs, the exact approval code, fee revalidation, legal partial fills, insufficient partial fills, timeout without retry, reconciliation of a timed-out OCO, preservation during Trading Disable and release only after an offline exit is reconciled.

A public-only Spot Testnet refresh at 16:30:45.727 UTC produced 0.0034 ETH, limit 1,576.24 USDT, take-profit 1,655.06 and stop 1,568.35. With the previously observed zero fee rates it computed principal 5.359216, reserve 5.372578, and conservative stressed loss 0.19663 USDT. The public sample requires a fresh signed account and market plan before any execution. The first operator launch found a launcher working-directory typo. Subsequent GET-only attempts isolated an unusable account UID. The corrected reader binds the baseline to the authenticated Testnet key when the UID is unavailable or outside safe decoding. Exchange order and fill identifiers preserve large JSON integers separately, without rounding. No Testnet orders, Production requests, dashboard builds or release packaging were performed. [Supervised operator procedure](PRODUCTION_RELEASE_RUNBOOK.md#supervised-spot-native-protection-scenario)

**Focused verification PASS on the Development worktree.** Ran `node .\node_modules\vitest\vitest.mjs run src/sessions/spot-testnet-execution.test.ts src/sessions/binance-execution.test.ts src/sessions/binance-private-rest.test.ts --maxWorkers 1 --no-file-parallelism`. All 41 cases passed. Ran `node .\node_modules\typescript\bin\tsc --noEmit` in Market Engine, checked PowerShell parsing and the launcher entry path, and ran `git diff --check`. All passed.

**Authenticated Plan PASS, operator-reported.** At 16:36:33.229 UTC the corrected `Start-ArbixSpotTestnetProtection.ps1 -Mode Plan` reconciled the baseline with 10,000 available virtual USDT and verified zero account-symbol commission. Scenario `265124742cd614d2` reported 0.0034 ETH at a 1,576.65 USDT IOC limit, take-profit 1,655.49, stop trigger 1,568.76, reserve 5.373972, and conservative stressed loss 0.196671 USDT. The plan receipt showed `orderSubmissionAuthorized: false`.

**Entry, Binance OCO acceptance and open-position restart PASS, operator-reported.** The separately executed ETHUSDT intent `265124742cd614d2` remained `PROTECTED` on reconciliation after restart. The reported quantity was **0.0034 ETH**, entry ID `6463842`, and OCO list ID `342461`. The report did not include individual protective-leg IDs, execution prices, commissions or timestamps. This update used the operator's report without accessing the exchange, modifying orders, building or rerunning tests.

**Exchange-side SL PASS from signed Binance GETs.** At 17:02:01.340 UTC, the operator's new GET-only `-Mode Inspect` read entry fill `406367` at 16:40:31.905 UTC for 0.0034 ETH at 1,573.68 USDT, and stop fill `406410` at 17:00:12.624 UTC for the full quantity at 1,568.11 USDT after the 1,568.97 trigger. Fees were zero. OCO `342461` was `ALL_DONE` with the TP sibling expired and unfilled. Net realized exchange result was −0.018938 virtual USDT.

**Local settlement and idempotence PASS.** The two signed reconciliation runs at 17:04:18.408 and 17:05:55.619 UTC returned identical `FLAT` receipts with zero quantity and reservation and no issue. SQLite `quick_check` passed on a read-only copy. The copy contained one inactive intent, one fill each for entry and stop, and none for the expired target. Fill IDs were unique. Baseline plus fills reconciled to 1 free ETH and 9,999.981062 free virtual USDT, consistent with both successful signed balance checks. The original journal hash remained unchanged. This Spot scenario is closed.

**Futures Demo connectivity pending.** Public Demo `/fapi/v1/ping` and `/fapi/v1/time` both timed out from the workspace. The official Demo API Management URL returned HTTP 202. That establishes an HTTP response, while sign-in and key creation remain unverified. No Futures credentials or exchange order requests were used. [Setup and readiness gates](PRODUCTION_RELEASE_RUNBOOK.md#futures-demo-readiness)

## Spot Testnet native protection preflight

**Public data and account scope PASS.** One public `exchangeInfo` query compared BTCUSDT and ETHUSDT. ETHUSDT showed `TRADING`, Spot and OCO allowed, LIMIT, LIMIT_MAKER and STOP_LOSS supported, tick 0.01 USDT, lot 0.0001 ETH, and 5 USDT `NOTIONAL` minimum applied to market orders. The side-specific reference multipliers were 0.5 to 1.2 for buys and 0.8 to 2 for sells. The public ETHUSDT sample at 16:17 UTC showed 1,574.72 bid, 1,574.73 ask with 25.4312 ETH offered, last trade 1,574.73, five-minute average 1,573.52142028, and Testnet reference 1,573.46882352. The first market command abbreviated the response. A bounded repeated capture retained the complete public sample. [Market receipt](../tmp/spot-testnet-protection-public-market-20261230.json)

The operator's scoped signed GET at 16:20:11.897 UTC reported 10,000 free virtual USDT, 1 free ETH, zero locks on both, zero open orders, `canTrade: true` and 549 positive non-quote asset balances. Existing ownership rules reject an unmatched non-quote balance. The initial commission GET returned HTTP 200 with semantic parsing failure. The revised probe uses complete standard, special and tax components without relying on discount metadata. The operator's repeat returned maker sell, taker buy and taker sell rates of 0 for this Testnet symbol. No actual fill fee has been observed.

**Offline PASS.** Ran `node .\node_modules\vitest\vitest.mjs run` with `--maxWorkers 1 --no-file-parallelism` and a focused name filter in `binance-private-rest.test.ts` and `binance-execution.test.ts`. Eight cases passed, covering host and GET-only scoping, scoped fees and balances, missing fee fields, unknown-outcome retention, owned-fill OCO linkage, unowned virtual holdings, the ten-position reserve cap and disable/restart. One additional staged ETHUSDT fixture passed with the observed filters and zero commission. The fixture reserved 5.36741 virtual USDT before staging a 0.0034 ETH entry, then linked entry/list/leg IDs, disabled trading and reconciled existing protection twice. Ran the Market Engine `tsc --noEmit` and the PowerShell parser successfully. No actual Testnet entry or order-list placement, order cancellation, dashboard rebuild, Production authenticated read or paper ledger change occurred. The isolated Testnet order transport and Spot-only ownership reconciliation remain open. [Runbook](PRODUCTION_RELEASE_RUNBOOK.md#supervised-spot-native-protection-scenario)

## RC.9 standalone and native protection preflight

**Package and isolated launch PASS.** Reused the verified `build-crPU6s` without a Vite rebuild. Ran `node --import tsx src/api/stage-production.ts 0.1.0-rc.9` once from `apps/market-engine`. `Start-Arbix.ps1 -Verify` passed native SQLite and all 1,437 entries on Windows x64 Node ABI 137. Manifest SHA-256 is `0d53293be5ef7f8e09d1dc42669be15cc728eeaa510e6bdc50b34c5fb1b053c3`. The served assets matched the previous Development receipt byte for byte. The package contains precompiled runtime and dashboard assets, with no order-capable native entry point, Testnet CLI, TypeScript compiler, tsx, Vite or test runner required or shipped as runtime dependencies.

The populated smoke copy initially hit the intended Futures portfolio binding. Remapped the combined profile and 417 equity rows to the copied Spot path in the disposable copy only. The same precompiled launcher then started **STOPPED** on port 5173. Both product states were stopped, the API returned zero current entries and open positions, 19.49935778 USDT Spot and 20 USDT Futures, a USD 50 ceiling, 60 minutes and five entries, and 22 existing Timeline rows. The default ten-position cap, five-second cooldown and management-phase code were present. A separate isolated backup verified. Enter closed the isolated launcher with exit 0. Both copied writer markers and the listener released. SHA-256 matched all 25 recorded original state and rc.8 receipt files, and all four original backup directory names were unchanged. No browser suite, market session, feed or exchange order ran. [Release smoke receipt](../tmp/rc9-acceptance-fh1rVK/release-smoke.json)

**Native execution contract PASS offline.** The Market Engine typecheck and all 19 focused tests across `binance-execution.test.ts` and `binance-private-rest.test.ts` passed. Tests cover stale and insufficient available USDT, competing reservations, durable cooldown, distinct contemporaneous Spot and Futures protection, open order identity and quantity checks, fixture partial IOC protection, partial and offline exits, idempotent reopen, and non-liquidating disable/shutdown. Signed read helpers verified global orders and positions, bounded order fill/commission and funding histories, and fail-closed Testnet host, credential-scope and HTTP verb checks. The Testnet PowerShell launcher parsed successfully. It was not run with credentials. Live stays locked and production exchange orchestration, account-wide history settlement and supervised protective-order acceptance remain open. [Testnet runbook](PRODUCTION_RELEASE_RUNBOOK.md#isolated-binance-testnet-preparation)

## Development bundle and Futures ledger integrity

**Ledger PASS.** Original Futures database `continuous-research-futures.sqlite` was 319,488 bytes, last written `2026-12-30T14:53:34.571Z`. Its SHA-256 was `3ec3b1a632e6d206b4fea55f7f6fba66845c65f73d88916b996c08c2f5c96d2c`, with no original WAL, SHM or writer marker present. Copied the original, the `20261230130157138-w9sq0M` backup with its zero-byte WAL and 32,768-byte SHM, and the earlier read-only copy to isolated forensic files. SQLite `integrity_check` returned `ok` and foreign-key checks returned zero violations on all working copies. The earlier copy has the same main file hash. The older backup predates later paper activity but agrees on the stopped 20 USDT wallet and zero Futures trades, positions and receipts.

**Exact cause.** The current file has five additional SQLite pages from the Timeline table, its two indexes and the schema page split. Reconstructed the 73-page pre-change file on a copy using the matching schema leaf from the backup. It matched the saved SHA-256 `a82bb2566cd34e16633247dde71946c60e076df6315499a3c0b9bde2b7a6990f` byte for byte and passed integrity and foreign-key checks. Every pre-existing table had the same row digest before and after, including the wallet, positions, receipts, equity observations and admission journal. Running the existing Timeline initializer SQL on another copy yielded the current SHA-256 exactly. The Timeline was empty. The hash drift reflects only the SQLite schema initialization. The original databases and original backup files retained their starting hashes, and no recovery, reset or checkpoint ran on them. [Integrity receipt](../tmp/futures-ledger-integrity-kWobm9/integrity-receipt.json) · [Initializer](../apps/market-engine/src/portfolio/paper-decision-timeline.ts#L75)

**Historical process UNKNOWN.** The experimental server startup initializes that schema on the Futures database when it owns the shared timeline. This is a plausible code path for the recorded modification. Windows Restart Manager returned zero current holders of the file while Development preview Node PID 8828 owned the loopback listener. The narrow Windows Security audit window returned no matching file-access events, and the Sysmon operational channel was unavailable. The initiating historical PID and command could not be verified. [Startup call](../apps/market-engine/src/api/server.ts#L212)

**Bundle and safety PASS.** With the worktree based on `f8eb9cc`, the package manifests, workspace settings and lockfile had no pending changes. The old receipt was stale. The canonical command `pnpm --config.verify-deps-before-run=false --filter @arbix/market-engine exec node --import tsx src/api/prepare-dashboard.ts` compiled once with Vite 8.4.2. An independent `--verify` passed for `build-crPU6s`. Chromium and local HTTP checks matched the served HTML, JavaScript and CSS byte-for-byte to the verified files. All 11 routes used one sidebar and displayed STOPPED in the existing shell. The real API returned a fixture terminal with neither product control, settings policy, fills nor a paper session. HTML and API checks observed zero off-origin requests, WebSocket connections, mutation requests or browser exceptions. The preview process had loopback sockets only at the final sample. No original writer or sidecar appeared.

**Controls rendered in browser-only fixtures.** The real preview keeps policy edits and Start unavailable. Labeled browser-only GET response replacements exercised the same served components. Settings showed separate Spot and Futures fields, the USD 50 hard ceiling, the ten-position default and five-second cooldown. The opt-in management input accepted 1–15 minutes and defaulted to Off. A fixture management phase showed both UTC deadlines and hid Start. The browser sent no Start, settings update or other mutation. The browser probe was closed and the real preview stayed available at `http://127.0.0.1:5173/`. Focused verification only. No release packaging, dependency install, real market session or strategy acceptance. [Browser and asset receipt](../tmp/futures-ledger-integrity-kWobm9/browser-receipt.json)

## Post-entry management, capital pacing and native protection

Implemented in Development source on base `f8eb9cc` with the existing worktree changes. No release was staged and no market session was started. The existing rc.8 bundle does not include these changes.

| Scenario | Offline result |
| --- | --- |
| Timed entry cutoff and opt-in management | Admission closes at cutoff. Broad work aborts and shared protection continues. The same position can recover fresh data without reopening admission. Distinct control phases and timestamps render through the existing dashboard. The default and non-research session paths retain immediate drain. |
| Paper SL/TP, deadline liquidity and restart | Spot REST and reconnect cases preserve SL/TP and reuse normal partial exit receipts. Deadline-only drains decline insufficient Spot or Futures depth. Spot reopens with original quantity and SL/TP and the recovery latch intact. Sufficient Futures depth settles under the management deadline reason. The bounded timeout retains exposure. |
| Capital, pending orders, position count and pacing | Fixtures reject insufficient available funds, a pending order, duplicate SQL reservations and overlapping submissions. Paper enforces the ten-position default across both products and honors persisted entry timestamps. Settings validate, persist and reopen with the configured count and cooldown. The transaction and existing combined capital guards preserve the USD 50 paper ceiling. |
| Native acceptance and rejection | Spot partial IOC protects legal net inventory and retains a separate sub-grid quantity. Fixture OCO and both protective legs are read back and their IDs persist. Both Futures hedge sides use scoped close-position orders. One-way uses reduce-only quantity. A rejected target leaves the verified stop in place. Ambiguous repair stays locked. |
| Disconnect, REST failure and interrupted process | Disconnect invalidates the fixture entry switch. Unknown REST and a durable pre-submit reservation survive SQLite close/reopen. No duplicate order or reservation is accepted. A started engine must reconcile before enabling entries. |
| Partial exit, duplicate recovery, missing protection and offline settlement | Unverified remaining bracket retains the reservation. Repeated recovery confirms matching orders without exchange writes. Missing or duplicate protection blocks startup. Fixture-native TP while the engine is absent reconciles to flat and releases the reservation exactly once. |
| Trading Disable and graceful shutdown | Fixture disable blocks entries and shutdown leaves both accepted protective orders intact. Fixture drain and emergency intent is auditable. Exchange-authorized drain execution and Production wiring remain open. |

Ran the existing Vitest CLI with `--maxWorkers 1 --no-file-parallelism`, filtered to the session, Spot, Futures, operator settings, Timeline, Binance execution and private reconciliation cases. The first engine selection passed 22 cases. The follow-up passed eight after extending the durable reservation, Futures position-mode and settings fixtures. One additional operator-action fixture passed. The dashboard selection passed four in `TradingTerminal.test.tsx`. Ran `node .\node_modules\typescript\bin\tsc --noEmit` separately in both packages. No full suite, build, exchange session, Testnet request, account credential use or real order. The crash, restart and executions are deterministic fixture evidence. Actual exchange order survival, exchange-side triggers, account-wide fee and funding reconciliation, multi-position Production operation and a populated-state release remain unverified. [Production gate](PRODUCTION_RELEASE_RUNBOOK.md#continuous-production-and-native-protection)

The final preservation check matched the original Spot SHA-256 and all eight replay response hashes. The current Futures SHA-256 is `3ec3b1a632e6d206b4fea55f7f6fba66845c65f73d88916b996c08c2f5c96d2c`, differing from the earlier rc.8 receipt. A read-only copy matches the historical stopped 20 USDT wallet with zero fills, fees, funding or positions. It contains an empty Timeline table. The latest equity observation is `14:09:14.308Z` and the latest admission is `13:41:06.944Z`. The cause of the file modification is unverified. This task ran tests against isolated fixtures and left both original files and the older hash receipt intact.

## December 30 post-exit Binance replay

Six closed Spot positions were read from the original standalone ledger. The replay used eight public Binance Spot REST responses, one 1m and one 15m series per symbol. All eight returned HTTP 200 and passed SHA-256, count and candle continuity checks. Each trade was followed for up to four hours after exit, with a common cutoff at 14:25 UTC. Bars spanning entry or exit are identified separately, and the table uses completed 1m bars wholly inside each phase for extrema and first threshold prints. The 15m series confirmed the broader ranges and cannot establish intra-bar order. No runtime started. Both original SQLite databases matched their previously recorded SHA-256 hashes. [Raw response receipt](../tmp/post-exit-market-replay-20261230-CDnQzH/receipt.json) · [Replay with 1m/15m boundaries and archived quotes](../tmp/post-exit-market-replay-20261230-CDnQzH/replay-summary.json)

| Spot position · all v1, 15m | Entry → exit · UTC | Stop / target | Held 1m low–high | First post-exit threshold prints · UTC | Actual exit · settled net USDT |
| --- | --- | --- | --- | --- | --- |
| 1 ENAUSDT Trend Following | 08:33:41.046 → 08:47:40.808 | 0.121572 / 0.125256 | 0.1224–0.1233 | Target 10:40 at 0.1254. No stop print. | Operator recovery · −0.03401775 |
| 2 ENAUSDT SMC | 08:50:53.006 → 08:58:57.589 | 0.1213264 / 0.1256244 | 0.1226–0.1231 | Target 10:45 at 0.1258. No stop print. | Operator recovery · +0.01473844 |
| 3 PUMPUSDT SMC | 09:01:04.093 → 09:54:09.551 | 0.003447132 / 0.003569247 | 0.003452–0.003524 | Stop 10:03 at 0.003446, then target 12:09 at 0.003570. | Operator recovery · −0.11172984 |
| 4 STRKUSDT Trend Following | 13:15:21.212 → 13:22:21.408 | 0.0666864 / 0.0687072 | 0.06697–0.06742 | Target 13:35 at 0.06883. The stop was already confirmed at exit. | Hard stop-loss · −0.15211526 |
| 5 PUMPUSDT Trend Following | 13:22:33.962 → 13:30:05.655 | 0.00346302 / 0.00356694 | 0.003465–0.003499 | Stop 13:38 at 0.003463, then target 14:02 at 0.003605. | Strategy invalidation · −0.08452211 |
| 6 ETHUSDT SMC | 13:41:06.944 → 14:09:31.603 | 1570.19 / 1612.1457 | 1576.05–1581.54 | Neither threshold. Complete post-exit range was 1580.07–1598.48. | Session drain · −0.13299570 |

**Executable evidence.** Entry admissions and exit receipts supply depth at recorded decisions. The saved catalogue supplies intermittent best bids and asks with size. None showed a target before the corresponding close. The STRK exit used synchronized WebSocket depth with a 0.06664 bid for 232.26 STRK against a legal sell of 177.96. At 13:45:52.392 the archived bid was 0.06953 for 529.99 STRK, above target and sufficient for the original size. The five later target-side quotes also showed enough size. These were hypothetical sell opportunities for an already-closed position. No retained quote established a full-size target execution for either ENA or PUMP position. Both PUMP target prints followed stop-level prints, whose executability remains unknown. Candle highs and lows record trades and do not establish side, executable size or a fill. The Binance public Spot REST book endpoint returns a current snapshot, and the public Spot download archive did not supply continuous historical order-book depth for these windows. [Binance Spot market-data endpoints](https://developers.binance.com/en/docs/catalog/core-trading-spot-trading/api/rest-api/market) · [Binance public data archive](https://github.com/binance/binance-public-data)

**ETH deadline and rounding.** The held 1m low was above the 1575.90 entry in every wholly held bar. The entry minute printed 1575.59 and straddles the entry, so that low cannot be placed before or after it. All overlapping bars stayed above the 1570.19 stop. The exit at 1580.76 used a fresh synchronized bid for 81.4745 ETH. The receipt says `session drain` and followed the 14:09:31.153 entry deadline by 450 ms. The timed path is strongly supported. No separate action event survived to exclude an operator drain at the same instant. The controller invokes `drain()` at the deadline or entry limit, and the Spot exit path prioritizes the drain reason over SL/TP. ETH's original maximum holding time ended at 17:41:06.944. The evidence supports a policy-driven exit and does not establish a profitable alternative exit. [Session controller](../apps/market-engine/src/sessions/paper-session.ts#L279) · [Spot protection priority](../apps/market-engine/src/spot/spot-paper-runtime.ts#L460)

ETH bought 0.0076 ETH for 11.97684000 USDT. Its 0.0000076 ETH buy fee left 0.0075924 ETH. The recorded 0.0001 lot step and 5 USDT minimum notional allowed a sale of 0.0075 ETH. The remaining 0.0000924 ETH was below both constraints, carried 0.145758918919 USDT of cost basis and had zero recognized proceeds. Its mark at exit was 0.146062224 USDT. The sale generated 11.85570000 USDT before the 0.01185570 USDT sell fee, leaving 11.84384430 USDT net and the recorded −0.13299570 USDT. Full exit break-even after fees and the lot haircut was approximately 1598.51051 USDT, or 1598.52 on the price grid. The later 1598.48 candle high was below that price, and no post-exit executable ETH bid was retained. The 0.0077 ETH entry lot would have cost 12.13443 USDT at the same price, above the 12 USDT entry budget. Existing sizing already subtracts the base fee and tests full legal exits at current bids, stressed stop and target, including depth, minimum notional, fees and net risk. This was an execution-grid cost. No accounting or sizing defect was confirmed. [Spot sizing](../apps/market-engine/src/spot/spot-paper-pricing.ts#L83)

### Strategy comparison and evidence limits

Guarded receipts and independent modeled held-out windows are separate evidence classes. Guarded drawdowns below are from consecutive closed positions only. Historical drawdown is the worst reported individual held-out window within each strategy. Values are USDT after modeled or settled fees and executable-price effects. The index covers 13 historical windows. [Reviewed validation index](../tmp/guarded-spot-holdout-20261223/validation-index.json)

| Strategy v1 | Guarded 15m closes, net, maximum closed-only drawdown | Independent 1m held-out closes, net, worst-window drawdown |
| --- | --- | --- |
| Trend Following | 3, −0.27065512, 0.27065512 | 0, unavailable, unavailable |
| SMC | 3, −0.22998710, 0.24472554 | 20, −1.091238392564, 0.300698753485 |
| Momentum | 0, unavailable, unavailable | 0, unavailable, unavailable |
| Mean Reversion | 0, unavailable, unavailable | 0, unavailable, unavailable |
| Breakout | 0, unavailable, unavailable | 4, +0.237298633023, 0.130415395793 |
| Volatility | 0, unavailable, unavailable | 0, unavailable, unavailable |

- **Instrument.** Guarded ENA 2/−0.01927931, PUMP 2/−0.19625195, STRK 1/−0.15211526 and ETH 1/−0.13299570 (closes/net). Held-out SMC closed BTC 6/−0.385563434680, ETH 4/−0.195544772579, SOL 5/−0.154559894866 and XRP 5/−0.355570290439, with one unresolved SOL position. Held-out Breakout closed once per instrument: BTC +0.162378756999, ETH −0.130415395793, SOL +0.111771709140 and XRP +0.093563562677. The original 1m independent modeled results cannot establish 15m performance.
- **Regime and reasons.** The three Trend Following BUY entries imply a bullish primary regime, positive EMA slope and price above EMA under v1. The three SMC BUY entries imply bullish SMC evidence, non-bearish structure and a non-premium location. Retained price-action direction is a separate field. Raw regime, indicator and volume frames are incomplete, so finer regime statistics are unavailable. Guarded exits group into three operator-recovery exits (−0.13100915), one hard stop (−0.15211526), one strategy invalidation (−0.08452211) and one session drain (−0.13299570). The held-out reports preserve fill-level tags such as `strategy` and `remainder` and omit per-trade regime labels. Remainder fills are part of an exit and cannot be used as extra trades or independent exit signals. [Retained multi-timeframe evidence](#retained-entry-confluence)
- **What the sample supports.** The six guarded trades settled −0.50064222 USDT. One trade won, and the closed-equity drawdown was 0.50064222 USDT. Trend Following incurred a stop and a confirmed invalidation. The SMC guarded sample contains only operator and timer exits, and SMC had negative net in every held-out instrument in this index. Breakout's positive aggregate comes from four trades. These results establish neither a promotion case nor grounds to retire any strategy. The confirmed weaknesses are low sample coverage, incomplete regime evidence and sensitivity to deadlines and small-order exit economics.

### Proposed bounded position management after entry cutoff

For a separately approved change, keep immediate drain as the default and add an opt-in position-management window capped at 15 minutes after entry time or quota runs out. Block new entries atomically, stop discovery work and retain only the open-position market feeds and bounded REST fallback. Continue existing SL/TP, fresh-evidence continuation and protective exit checks. Honor each original maximum holding deadline and any pending exit. At the management deadline, enter the existing guarded drain. Portfolio and monthly loss limits, resource limits, emergency controls and recovery take precedence throughout. If no fresh executable price is available, retain unresolved positions and reservations under the existing latch and never synthesize a fill. Persist entry cutoff, management deadline and final exit trigger separately. Keep operator-requested drain explicit and separately confirmed. This is a design proposal with no runtime changes or test runs.

## rc.7 completed continuous paper session review

The original research ledgers were queried read-only after the session. Spot was stopped and flat, with zero Futures positions. The three positions below belong to the session started at `2026-12-30T13:09:31.153Z`. Its last recorded entry deadline was `14:09:31.153Z`. The research ledger and all three original catalogue receipt hashes verified. The older operator-recovery exits belong to earlier sessions.

| Trade | Entry and exit · UTC | Settled reason | Settled net · USDT |
| --- | --- | --- | ---: |
| STRKUSDT Trend Following v1 | 13:15:21.212 at 0.06736 → 13:22:21.408 at 0.06664 | Hard stop-loss. The best synchronized bid was below the 0.0666864 stop. | −0.15211526 |
| PUMPUSDT Trend Following v1 | 13:22:33.962 at 0.003497 → 13:30:05.655 at 11.92211 ÷ 3,426 | Research strategy invalidated. The bid was between SL and TP. The original continuation predicate inputs were not saved. | −0.08452211 |
| ETHUSDT SMC v1 | 13:41:06.944 at 1575.90 → 14:09:31.603 at 1580.76 | Session drain, 450 ms after deadline. The exit bid was above the 1570.19 stop and below the 1612.1457 target. The timer is strongly supported. A separate action log did not survive to distinguish an operator drain at the same instant. | −0.13299570 |

All entries were recorded as `strategy entry`, and all three admissions recorded `Paper entry settled.` The entry books were observed in the fill millisecond. Exits used synchronized WebSocket depth, with ages of 0 ms for STRK and ETH and 491 ms for PUMP. ETH sold 0.0075 ETH in one fill against 81.4745 ETH visible at the best bid. No exit was partial. Out of the 0.0076 ETH purchased, 0.0000076 ETH paid the entry fee and 0.0000924 ETH remained below the 0.0001 ETH lot. The exit fee was 0.01185570 USDT. PUMP retained 0.57 PUMP and STRK retained 0.00186 STRK below their lot sizes.

### Retained entry confluence

The three analyses used 15m confirmations and archived price-action summaries. Support and resistance pairs are shown in that order. `Undetermined` was the recorded price-action direction on each retained timeframe. The analysis did not save numeric primary regime, EMA or relative-volume inputs for these trades.

| Instrument and confirmation · UTC | 15m primary setup | Retained higher-timeframe evidence | Admission economics |
| --- | --- | --- | --- |
| STRKUSDT at 13:15, frame observed 13:15:16.198 | Entry band 0.067339792–0.06736. Support/resistance 0.06615/0.06822. Trendlines 0.06684/0.068476. Bullish FVG 0.06344–0.06358 and upper liquidity sweep at 0.06822. | 1D previous O/H/L/C 0.05451/0.06146/0.05370/0.05870, trendlines 0.04146/0.067176666667. 4H support/resistance 0.0537/0.06767, trendlines 0.05598/0.077984285714, FVG 0.05944–0.06141. No 1H summary was retained. | 2.97000 bps entry spread. Modeled net target +0.18922626 USDT and stressed loss 0.16811564 USDT after sizing. |
| PUMPUSDT at 13:15, frame observed 13:22:27.744 | Entry band 0.0034969506–0.003498. Support/resistance 0.003444/0.0036. Trendlines 0.003490444444/0.003625333333. FVG 0.003459–0.003464. Bullish structure and premium dealing range 0.003444–0.0036. | 1D previous O/H/L/C 0.003497/0.003575/0.003319/0.003415, trendlines 0.0026465/0.003460571429. 4H support/resistance 0.003319/0.003534, trendlines 0.003412/0.003493, FVG 0.003124–0.003136. 1H support/resistance 0.003345/0.003529, trendlines 0.003378428571/0.003526083333, upper-wick rejection and FVG 0.003505–0.003535. | 2.86041 bps entry spread. Modeled net target +0.18623086 USDT and stressed loss 0.16629426 USDT after sizing. |
| ETHUSDT at 13:30, frame observed 13:41:05.826 | Bullish lower sweep, structural invalidation 1570.19 and entry band 1575.42723–1575.9. Support/resistance 1573.12/1590.61, trendlines 1575.278333333333/1596.076666666667, FVG 1583.11–1584.31. | 1D previous O/H/L/C 1574.69/1587.85/1524.30/1537.75, trendlines 1611.696666666667/1649.57, FVG 1414.79–1415.08. 4H support/resistance 1524.3/1587.85, trendlines 1525.411111111111/1557.71, FVG 1551.39–1570.22. 1H support/resistance 1533.89/1581.2, trendlines 1533.25/1608.8. | 0.06346 bps entry spread. Modeled net target +0.0779931 USDT and stressed loss 0.2357928 USDT after sizing. The earlier signal target estimate was +0.243969511124 USDT. |

The accepted Trend Following BUY signals imply that the engine saw a bullish primary regime, positive EMA slope and close above the EMA. The ETH SMC BUY implies bullish SMC evidence, a non-bearish structure and a non-premium dealing location at evaluation. The stored context supports the descriptions, but cannot independently reproduce every predicate without the original candle frames and indicator values. PUMP's premium location and STRK's upper sweep supplied context and are not Trend Following vetoes. Actual displayed entry depth supported the legal sizes. The four persisted Federal Reserve events were outside the 24-hour publication window for all three entries and carried no reactions. There is no retained in-window news or relative-volume confirmation to credit to these entries, and none carried eligible held-out performance. All three were justified under the experimental admission rules as captured, with no proof of positive strategy expectancy.

### Cost and exit attribution

The trading strategies accounted for two exit losses totaling −0.23663737 USDT. The ETH session drain contributed −0.13299570 USDT. There were zero operator-recovery exits in this session. Observed mean net was **−0.123211023333 USDT per trade** across three positions. It includes the timed drain, so it is not an estimate of out-of-sample strategy expectancy.

Gross price P&L on the gross bought quantities at actual exit VWAP was −0.150005231991 USDT. Recorded fees at the execution marks totaled 0.0716081304 USDT. Valuing the base-denominated entry fees at the exit prices for the gross-to-net bridge gives combined fees of 0.071458125168 USDT. Residue marked at exit accounts for the remaining 0.148169712841 USDT. The ETH contribution was 0.146062224 USDT, with durable residue cost basis of 0.145758918919 USDT. ETH's underlying gross price gain was 0.036936 USDT before those costs. There was no adverse entry slippage versus the conditional entry prices. PUMP executed 2.85878 bps below its buy limit. PUMP's exit crossed one additional bid level for 0.00037 USDT of depth slippage, about 0.310338 bps versus top bid. STRK and ETH used only the best bid. STRK realized 6.95794 bps below its trigger due to the available bid, with no additional depth sweep.

## rc.8 packaged Timeline and recovery verification

On Development base `9e4f4f0` with existing local changes, both package typechecks passed. Ten selected engine cases covered receipt and admission joins, unknown historical session handling, pagination and retention, screened abstentions, recovery readiness, deadline handling and monitoring-only protection. Four selected dashboard cases covered Timeline filters, exit categories, recovery controls and connectivity. Used `node ./node_modules/typescript/bin/tsc --noEmit` in both packages and the existing Vitest runner with `--maxWorkers 1 --no-file-parallelism` and filtered tests in the Timeline, research, paper session, Spot and Futures runtime and Trading Terminal files.

The old dashboard receipt was stale. Canonical preparation built `build-QqQdbn` once and the independent `--verify` passed. `stage-production.ts 0.1.0-rc.8` and the release `Start-Arbix.ps1 -Verify` passed all 1,437 manifest entries and native SQLite on Windows x64 Node ABI 137. The manifest SHA-256 is `62AF89969D09848BCA838A5070933CF4DEC9537E454B347C014727D87036A3CC`.

Offline packaged Fastify injection served the Strategies route and its verified bundle including **Trading Decision Timeline** and **Reconnect & Resume Monitoring**. The precompiled Timeline read isolated copies of both research ledgers and returned the three original exits and exact settled net values. A labeled fixture observation survived closing and reopening the copied database. The packaged recovery route entered monitoring-only mode with a mocked product and rejected unconfirmed drain and non-flat reset. Networking stayed disabled in the fixture. The originals' SQLite, WAL and shared-memory hashes matched before and after. No standalone session was started. [Package check receipt](../tmp/lightweight-paper-20261230/standalone-rc8-verification.json)

## rc.7 Trend Following exit audit and Trading Decision Timeline

Read-only queries used both standalone research SQLite ledgers and the existing localhost terminal projection. Times below are UTC on December 30, 2026. No control requests were sent and no exchange requests were added. The existing session began at 13:09:31.153 UTC.

| Evidence | PUMPUSDT position 5 | STRKUSDT position 4 |
| --- | --- | --- |
| Entry | 13:22:33.962 at 0.003497 USDT, 3,430 PUMP | 13:15:21.212 at 0.06736 USDT, 178.14 STRK |
| Exit | 13:30:05.655 at VWAP 11.92211 ÷ 3,426 ≈ 0.003479892002335085 USDT, 3,426 PUMP | 13:22:21.408 at 0.06664 USDT, 177.96 STRK |
| Recorded trigger | Strategy invalidated. Best bid 0.003480 was between 0.00346302 SL and 0.00356694 TP. | Hard stop-loss. Best bid 0.06664 was below 0.0666864 SL. TP was 0.0687072. |
| Exit depth | WebSocket revision 2011954702, observed 13:30:05.164, 491 ms old. At 0.003480 there were 3,056 units. The remainder executed deeper. | WebSocket revision 3445134550, observed in the same millisecond as the fill. At 0.066640 there were 232.26 units. |
| Entry and exit fees | 3.43 PUMP valued at 0.01199471 USDT, then 0.01192211 USDT | 0.17814 STRK valued at 0.0119995104 USDT, then 0.01185926 USDT |
| Before-fee gross P&L on the gross bought quantity at exit VWAP | ≈ −0.058680431991 USDT | −0.1282608 USDT |
| Gross sell proceeds, net after sell fee and settled net position P&L | 11.92211, 11.91018789 and −0.08452211 USDT | 11.8592544, 11.84739514 and −0.15211526 USDT |
| Rounding | 1-unit lot, 0.57 PUMP segregated as residue | 0.01-unit lot, 0.00186 STRK segregated as residue |

Both entries were Trend Following v1 technical setups confirmed on the 13:15 UTC 15m candle. Neither carried eligible held-out performance. PUMPUSDT retained 1D, 4H and 1H context with an upper-wick rejection on 1H and a 15m fair-value gap at 0.003459–0.003464 in the premium dealing range. STRKUSDT retained 1D and 4H context and a 15m fair-value gap at 0.06344–0.06358 with a sweep at 0.06822. The admission journal shows accepted stressed loss of 0.16629426 USDT for PUMP and 0.16811564 USDT for STRK. Each exit had one completed legal-lot fill and no partial exit. Historical PUMPUSDT continuation logic could reject on the closed-price-versus-EMA check or verified adverse news. Neither the exact frame nor the predicate outcome survived, so the recorded reason cannot be narrowed further.

The live API showed BANANA/USDT synchronization after a 1006 close at 13:38:03, with zero exposure. The recovery notice cleared by 13:38:59. Later watchlists changed from BANANA and RED to ETH and ADA, and at 13:46:29 active ETH protection reported a connected WebSocket and fresh data. This confirms return to fresh operation, instrument changes and active protection. It does not establish the earlier ADAUSDT sequence or the upstream cause. The rc.7 status race could show market ready while its pending recovery advisory remained set. The source fix makes that projection conservative. Execution still uses the existing synchronized-market and risk gate.

The source adds a bounded 1,024-row observation store alongside the existing admission journal. Filters and pages merge captured screening, strategy and news observations with original receipt-backed entries and exits. Previously unrecorded strategy history and session IDs remain unavailable. No build or deployment changed the running rc.7 session.

Engine and dashboard passed `node ./node_modules/typescript/bin/tsc --noEmit`. Engine `node ./node_modules/vitest/vitest.mjs run --maxWorkers 1 --no-file-parallelism` passed 103 cases across `paper-decision-timeline.test.ts`, `research.test.ts`, `paper-session.test.ts`, `spot-paper-runtime.test.ts` and `futures-paper-runtime.test.ts`. Dashboard used the same worker flags with `src/pages/TradingTerminal.test.tsx -t 'recorded timeline|paper exit reasons|degraded position connectivity|distinguishes paper drain'` and passed four cases. Fixtures verify captured abstentions, confirmed fill attribution, combined filters, retention, pagination, loopback access and conservative market readiness. No runtime timeline data has been written by the existing rc.7 process.

## rc.7 non-liquidating connectivity recovery

On Development base `9e4f4f0` with local changes, typechecks passed in the engine and dashboard. The affected engine suites ran 80 cases serially. Tests covered active reconnect and synchronized admission, reopened monitoring that preserves a healthy Spot or Futures position and its protection, REST take-profit during Spot degradation, latch preservation, server rejection of unconfirmed settlement, and exit attribution. The dashboard ran four filtered cases covering the distinct controls, confirmation payload, degraded connection and the exit-reason breakdown. The fixtures used isolated SQLite databases and mocked feeds.

Used `node ./node_modules/typescript/bin/tsc --noEmit` in both packages. Engine tests used `node ./node_modules/vitest/vitest.mjs run --maxWorkers 1 --no-file-parallelism src/sessions/paper-session.test.ts src/spot/spot-paper-runtime.test.ts src/futures/futures-paper-runtime.test.ts`. Dashboard used the same flags with `src/pages/TradingTerminal.test.tsx -t 'distinguishes paper drain|settled paper exit reasons|shows degraded position connectivity|keeps Emergency Stop'`.

Built and verified canonical dashboard `build-LKUA7g` once with `prepare-dashboard.ts` and its `--verify` mode. `stage-production.ts 0.1.0-rc.7` and the standalone `-Verify` check passed with native SQLite, Node ABI 137 and 1,436 manifest entries. The manifest SHA-256 is `9B6617F31F75DF94CB7F5D02E339BC910C3B8982B14CF3D52B65E17B931BB552`. The rc.6 manifest hash matched the original. No standalone session was started and no research ledger was opened for writing by this work. Live-data monitoring recovery and populated rollback rehearsal remain unverified in rc.7.

## rc.6 PUMPUSDT reconciliation settlement

Read-only inspection on Development base `9e4f4f0` with local changes matched the served dashboard to rc.6 and read the current research SQLite WAL through a read-only connection. PUMP/USDT position 3, fill 6 settled at `2026-12-30T09:54:09.551Z` with reason `operator recovery`. The receipt records REST revision 2011546275, observed at `2026-12-30T09:54:09.376Z`, and 286,801 PUMP bid at 0.003464 USDT. All 3,435 legal units filled at that price. The 0.003447132 stop and 0.003569247 target remained on the position. The exit fee was 0.01189884 USDT and the entry fee had been 3.439 PUMP, valued at 0.011998671 USDT. Proceeds after the exit fee were 11.88694116 USDT against 11.998671 USDT entry cost, with 0.561 PUMP of sub-lot residue segregated at zero realizable value. Settled net P&L was −0.11172984 USDT.

This is market-backed paper reconciliation evidence. The exit was independent of SL, TP or strategy invalidation. The server maps **Reconcile and Drain** to reduce-only recovery and maps **Reset Recovery Latch** to a distinct flat-and-stopped check and latch write. The post-settlement API reported STOPPED, no open positions or pending exits, and both latches clear. The exact time of the Reset request was unavailable because no action transcript was retained. No production order or sustained recovery metrics were observed.

Dashboard typecheck and two filtered serial `TradingTerminal.test.tsx` cases passed with `-t 'distinguishes paper drain|keeps Emergency Stop'`. One existing filtered serial engine case in `paper-session.test.ts` passed with `-t 'locks both products on disconnect and requires explicit reduce-only recovery and reset'`. The UI test verified the loss warning, separate endpoints and no reset button with retained exposure. The running app was neither rebuilt nor restarted, and the inspection issued no mutation requests.

## Persistent open-position protection rc.6

Verified on Development base `9e4f4f0` with existing local changes. Read-only `GET /api/terminal` on the existing listener identified one entry, one retained Spot position, both financial latches and the rc.5 PUMP/USDT WebSocket close code 1006 followed by Spot recovery exhaustion. It identifies the local teardown trigger. The exact upstream disconnect cause is unknown. [Observed state and release receipt](../tmp/lightweight-paper-20261230/standalone-rc6-verification.json)

| Result | Evidence |
| --- | --- |
| PASS OFFLINE | Engine and dashboard typechecks passed. The four affected engine suites passed 86 serial cases. Fixtures cover a repeated WebSocket outage, jitter and the retry cap, sequence bridge before recovery, Spot REST depth and rate limits, stale rejection, partial SL and TP fills, duplicate reduction prevention across feeds and ledger reopen, persistent drain, preserved latches and the existing Futures depth, funding, and reconciliation guards. |
| PASS OFFLINE | Three selected dashboard cases passed. The processed API response renders connection, last fresh UTC observation, retry timing and REST status separately from a financial latch. Session controls and the guarded research view still render. |
| PASS PACKAGE | Dashboard `build-ImCc5Y` was built once and independently verified. `Start-Arbix.ps1 -Verify` passed all 1,436 manifest entries and native SQLite using Node ABI 137. Manifest SHA-256 is `BA1707E2701687FD5439E021494ECA7AA9C01E6E8E0A15DE28A9494D5604182A`. Packaged dependencies contain no tsx, TypeScript, Vite or Vitest runtime. |
| NOT OBSERVED | Supervised rc.6 public-market reconnection, recovery and sustained resource use. Port 5173 remained owned by the existing rc.5 cohort. No rc.6 session, backup of the retained position or rollback rehearsal was started. |

Ran `node ./node_modules/typescript/bin/tsc --noEmit` in the engine and dashboard. Engine command used `node ./node_modules/vitest/vitest.mjs run --maxWorkers 1 --no-file-parallelism` with `src/adapters/orderbook-adapter-shutdown.test.ts`, `src/sessions/paper-session.test.ts`, `src/spot/spot-paper-runtime.test.ts` and `src/futures/futures-paper-runtime.test.ts`. Dashboard used the same runner flags on `src/pages/TradingTerminal.test.tsx -t 'degraded position connectivity|continuous guarded research|Emergency Stop'`. Build and staging used `node --import tsx src/api/prepare-dashboard.ts`, its `--verify` mode and `node --import tsx src/api/stage-production.ts 0.1.0-rc.6` before the packaged verifier.

## Standalone continuous guarded research rc.5

Staged `0.1.0-rc.5` on Development base `cfd7cc8` with the existing local changes. The package contains 1,436 manifest-verified files, uses Windows x64 Node ABI 137 and reuses the exact rc.4 dashboard fingerprint. Native SQLite and ordinary-file hashes passed verification. Normal launch uses precompiled JavaScript and the existing browser assets. [Release receipt](../tmp/lightweight-paper-20261230/release-verification-rc5.json)

| Result | Evidence |
| --- | --- |
| PASS OFFLINE | Engine typecheck and six focused serial cases passed. They cover isolated standalone profile selection, incompatible state and mode rejection, unchanged live and approved-paper gates, manual Start, session caps, Spot with Futures parked, bounded rotation, adaptive Spot fills and publisher evidence. Tests simulated market data. |
| PASS STOPPED | The packaged PowerShell launcher opened one plain Node listener on port 5173. The API returned continuous experimental research in STOPPED with 60-minute and five-entry initial limits, 20 USDT per wallet, zero reserves, no fills and live locked. Futures could not start without reviewed terms. The existing admission journal returned zero rows and the five news sources had no check timestamps. Isolated Chromium selected 60 minutes, entered five, and verified the enabled manual Start button without submitting it. Idle engine RSS was 61.9 MiB with 3.59 GiB host RAM available. [API](../tmp/lightweight-paper-20261230/standalone-rc5-stopped.json) · [Browser](../tmp/lightweight-paper-20261230/standalone-rc5-browser.json) |
| PASS ISOLATION | The separate research ledgers opened with their own schema, production-style local session guard and writer markers. Enter closed the launcher with exit code 0 and released the port and both writers. The scoped backup reopened with intact schemas, balances and zero fills. The ordinary paper config and both ordinary ledger hashes were unchanged. [Close and backup](../tmp/lightweight-paper-20261230/standalone-rc5-close-backup.json) |
| NOT OBSERVED | Market Start, new Binance evidence, publisher fetches, active paper fills, sustained RSS and recovery against public data. The STOPPED check created no catalogue receipts and exercised no live market session. |

From `apps/market-engine` ran `node ./node_modules/typescript/bin/tsc --noEmit` and `node ./node_modules/vitest/vitest.mjs run --maxWorkers 1 --no-file-parallelism` on the session, Spot runtime, and research test files with targeted case filters. Ran `node --check scripts/production-bootstrap.mjs` and the Windows PowerShell parser, then the existing stager for `0.1.0-rc.5`, `Start-Arbix.ps1 -Verify`, the standalone STOPPED smoke, and `Start-Arbix.ps1 -ContinuousGuardedResearch -Backup`. The existing dashboard was verified and reused.

## December 30 execution blockers and lightweight standalone

Development `cfd7cc8` with local recovery and execution changes. The previous manual supervised window ended at SAFE TO EXIT after about 1m 41s and 1.465 GiB available RAM. Its sampled screening showed 93 of 93 eligible rows, 30 visible evaluations across three instruments, three ETHUSDT conditional BUY samples and one advisory STRKUSDT LONG sample. There were no fills, fees, reserves or exposure. For two observed ETH protection levels, offline fixed-size reconstruction showed 0.30627323 and 0.30935590 USDT stressed losses at 0.0076 ETH. The actual per-tick rejected quantities and predicates were unavailable. A subsequent preflight on the old process timed out after the ETH socket's 20-second handshake timeout and latched both flat ledgers. Both latches were retained on reopen. [Prior capture](../tmp/continuous-guarded-recovery-20261225-01/capture-60m-2026-12-30T07-27-55-666Z/summary.json) · [Old preflight](../tmp/lightweight-paper-20261230/old-preflight-timeout.json)

| Result | Evidence |
| --- | --- |
| PASS OFFLINE | A deterministic ETH case rejects 0.0076 ETH at 0.30935590 USDT stressed loss. It admits 0.0071 ETH at 0.29918624 USDT stressed loss and 0.02913511 USDT modeled net, sells the executable remainder, preserves asset-specific sub-grid residue and reconciles balance, proof and journal on reopen. Insufficient funding/depth and unsupported fee scopes fail closed. |
| PASS OFFLINE | Sampled diagnostics persist the exact candidate failure or settled-entry outcome. Repeated outcomes for the same confirmation neither rebuild nor rewrite evidence. BBO/retention tests preserve sequence behavior and invalidate over-limit books. Catalogue tickers eliminate duplicate reads while fresh. A flat 60-second continuous preflight times out safely without creating a financial latch. Existing recovery and financial tests passed. |
| PASS STAGING | `build-rWrEHE` built once and verified. Standalone `0.1.0-rc.4` verified 1,436 files, dashboard hashes and native SQLite. Plain Node opened two isolated 20 USDT wallets with zero exposure and automation off. Launcher exited 0 and released the listener and writer markers. No trading or public-market Start was sent. Reopened the original Development cohort with its existing saved 60-minute/five-entry limits and both flat latches retained. [Release verification](../tmp/lightweight-paper-20261230/release-verification-rc4.json) · [Final Development reopen](../tmp/lightweight-paper-20261230/development-final.json) |
| NOT OBSERVED | Qualified fills, sustained active memory after optimization, and recovery on live market data. Futures stays blocked without a fresh reviewed contract and funding/margin evidence. Existing Production populated backup and rollback acceptance remains pending. |

The same 5.5-second isolated Chromium probe on the old idle Development page and the stopped `rc.3` standalone page recorded six versus one terminal reads. Browser working-set sums were 635.9 versus 634.7 MiB, private bytes 332.1 versus 327.8 MiB and renderer JS heap used 2.63 versus 2.20 MiB. These single browser samples do not establish material memory savings. Idle engine RSS was 61.6 MiB in both probes. Final `rc.4` reused the dashboard and added rejected sizing detail. It sampled at 62.5 MiB RSS, 14.3 MiB heap used, 2.9 MiB external and zero retained market candles/books. The final reopened Development app measured 85.7 MiB RSS, 17.4 MiB heap used and 3.4 MiB external. The old service did not expose heap/external counters. [Before browser](../tmp/lightweight-paper-20261230/before-browser.json) · [After browser](../tmp/lightweight-paper-20261230/after-browser.json) · [Final standalone stopped](../tmp/lightweight-paper-20261230/standalone-rc4-stopped.json)

An offline comparison of the old and new packaged book implementations used two 1,000-level books and 240 total updates with the same price checksum. Sampled process peaks were 49.5 versus 48.0 MiB RSS and 9.90 versus 9.43 MiB heap. Retained heap after GC was about 5.49 MiB in both. This exercises the changed book path and is not a full active-engine measurement or a leak test. Earlier supervised active engine RSS was 154.9–235.7 MiB. Chrome and VS Code had the largest measured host private commitments, and Windows reported a variable compression working set. The historical RAM stop was a host-wide shortage. The contemporaneous evidence does not identify the process responsible for the drop. [Offline fixture](../tmp/lightweight-paper-20261230/book-fixture-memory.json) · [Host process sample](../tmp/lightweight-paper-20261230/host-processes-after.json)

Engine and dashboard typechecks passed with `node ./node_modules/typescript/bin/tsc --noEmit` from their package directories. Focused Vitest runs used `--maxWorkers 1 --no-file-parallelism`: 19 distinct engine cases and four dashboard cases. The tests covered the sizing and admission journal, fee policy, order book, preflight, catalogue and shared ticker, guarded Futures compatibility, and dashboard controls/poll cadence. No repeated real-market observation window ran.

## Second continuous guarded outcome and December 30 resume

Development `cfd7cc8` with the existing recovery worktree. Inspected saved catalogue receipts, original stop evidence, temporary read-only copies of the database and WAL, and the current scanner and admission paths.

| Result | Evidence |
| --- | --- |
| PASS · Balance reconciliation | The second cohort had 60 combined equity samples over 30m 0.270s, from 21:38:38.572 to 22:08:38.842 UTC on December 24, and eight Spot catalogue receipts. Both ledgers stored `stopped`, with 20 USDT cash or wallet each, zero positions, fills or reservations, and zero fees, realized P&L and funding. The stop trigger and launcher exit were unavailable. |
| PASS · Recovery and preservation | Confirmed PID 21488 absent, port 5173 clear and exclusive access to the two database/journal sets. Ran `pnpm --config.verify-deps-before-run=false --filter @arbix/market-engine recover:writer-lock --local <ledger>` separately for the two affected ledgers. Both commands recovered the recorded PID markers. All six database/journal files and eight receipt hashes matched before and after recovery. Saved a checksummed backup before reopening the cohort. [Backup manifest](../tmp/continuous-guarded-recovery-20261225-01/pre-resume-20261230T072121Z/sha256.json) |
| PASS · Historical admission screen | Each second-cohort receipt contained 30–31 Spot liquidity-evidence rows. The configured fee estimate covered BTCUSDT and ETHUSDT only. Replaying the existing `priceSpotFill` fee and lot logic at the saved touches and 12 USDT budget gave BTCUSDT round-trip losses of 0.49548949–0.49873526 USDT, above the 0.30 USDT ceiling. ETHUSDT passed that specific check at 0.16636312–0.16696891 USDT. This reproduces the funding filter from historical prices. Entry still requires a fresh qualifying setup, executable depth, higher-timeframe evidence, sizing and risk checks. |
| NOT OBSERVED · Strategy counts and rotation | The second cohort retained no per-decision snapshots. Actual broad-screen totals, unique detailed instruments, per-strategy evaluation counts, technical, higher-timeframe, SMC, sizing, liquidity, risk or stale-data rejections, subscription changes and skipped qualifying entries are unknown. A flat rotation requires a fresh eligible target outside the active scope. The saved fee and loss filter leaves no second candidate across all eight snapshots. No missed qualifying entry or execution defect was demonstrated. |
| PASS · Prior comparison only | The separately sampled first cohort reached 93 of 93 eligible rows in its widest completed screen and retained decisions for 44 instruments. It recorded 512 sampled technical abstentions, six sampled candle/book-evidence abstentions, zero Spot conditionals and ten Futures conditionals that were advisory while Futures was parked. These are first-cohort samples, which can repeat a decision. |
| PASS · News persistence | The second cohort retained four Federal Reserve events and zero measured reactions. Five publisher sources are configured in the resumed profile. Source refresh and new events await manual Start. |
| PASS · Stopped launch | Verified `build-orjmZN` against checkout inputs and artifact hashes, then reused it through `scripts/Start-Arbix.ps1`. The reopened STOPPED profile has both 20 USDT balances, exposure zero, live locked, and no active recovery latch. Audited revision 2 limits the session to 60 minutes and five entries with NORMAL 1× and the USD 50 total cap. Futures entries remain off because the scoped reviewed terms file is absent. Prelaunch headroom was 4.532 GiB RAM and 26.4% CPU. The stopped sample was 3.525 GiB, 48.6% CPU and 85.8 MiB engine RSS. [Current preflight](../tmp/continuous-guarded-recovery-20261225-01/resumed-stopped-preflight-20261230.json) |
| NOT OBSERVED · New trial | Manual Start is pending. Market preflight refresh, new news activity, application-level market recovery or rotation, guarded fills, settlement and strategy profitability remain unverified for the resumed window. |

Historical public prices and rules are expired and were used for diagnosis only. The existing runtime refreshes evidence after manual Start. No source changes, rebuild, automated test rerun, exchange requests or new paper session were needed for this staging.

## Continuous market-data recovery

Development `cfd7cc8` with local fixes. The original failure occurred at the session-readiness gate. The catalogue receipt was about 165 seconds old and the most recent **sampled** ETHUSDT book observation preceded the first recovery sample by 3.684 seconds. The logs and projections cannot identify the last raw depth event, the socket state at failure, a sequence fault or a particular REST error. Flat Futures was latched by the prior global emergency path. Ordinary Spot rotation required a positive eligible shortlist, and the recorded session had zero qualifying Spot setups. [Original shutdown evidence](../tmp/continuous-guarded-acceptance-20261225-01/shutdown-evidence.json) · [Original reconciliation](../tmp/continuous-guarded-acceptance-20261225-01/acceptance-summary.json)

| Result | Evidence |
| --- | --- |
| PASS OFFLINE | Mock WebSockets and REST proved that a snapshot alone stays synchronizing, aged depth can request a bounded reconnect, a matching sequence bridge enables the replacement socket, late messages are ignored and a gap reports the expected and received sequence. HTTP 429 holds depth retries. Existing awaited cancellation and shutdown cases passed. |
| PASS OFFLINE | Mock sessions blocked entries immediately, skipped detailed screening while Spot recovered, resumed normal gates on fresh evidence, allowed one flat failover and honored timed Stop during degradation. Exhausted open exposure stayed latched. Isolated Spot fixtures verified old-feed teardown, original catalogue expiry, safe missing-rule handling and preservation of the held instrument. |
| PASS OFFLINE | Continuous Futures required fresh public data before resuming. Existing guarded LONG/SHORT settlement and reopen fixtures passed. Catalogue endpoint failures named the product and endpoint, preserved original timestamps and expired retained evidence. Candle rollover and publisher HTTP failure fixtures passed. |
| PASS STAGING | `build-orjmZN` verified without a build. The new isolated profile is STOPPED with two 20 USDT simulated balances, no positions, no entries and no latches. Policy revision 1 keeps Futures parked and enforces 30 minutes, two entries, NORMAL 1× and the USD 50 ceiling. The stopped sample showed 2.830 GiB available RAM, 9.6% CPU and 86.3 MiB engine RSS. [Receipt](../tmp/continuous-guarded-recovery-20261225-01/stopped-preflight.json) |
| NOT OBSERVED at the original checkpoint | The second cohort was still stopped when this checkpoint was recorded. Its subsequent December 25 outcome is recorded above. |

From `apps/market-engine`, ran `node ./node_modules/vitest/vitest.mjs run --maxWorkers 1 --no-file-parallelism` with the adapter shutdown, session, Spot runtime, Futures runtime, continuous catalogue, technical indicator and research files and targeted case filters. Four serial runs passed 11, 12, 3 and 5 cases respectively, with 27 distinct passing cases. `node ./node_modules/typescript/bin/tsc --noEmit` passed for the market engine. The dashboard and shared contract were unchanged. `node --import tsx src/api/prepare-dashboard.ts --verify` passed on the host after the sandbox prevented the Windows user lookup. No new public or private exchange requests, paper fills or session Start were performed during this batch.

## First continuous guarded paper acceptance

Development checkout `cfd7cc8`, 2026-12-25 local. The old bundle failed checkout input verification. The canonical preparation built once and an independent `node --import tsx src/api/prepare-dashboard.ts --verify` passed for `build-orjmZN`. The stopped profile launched through `scripts/Start-Arbix.ps1` on port 5173 and created new isolated Spot and Futures paper ledgers under `tmp/continuous-guarded-acceptance-20261225-01`. [Stopped preflight receipt](../tmp/continuous-guarded-acceptance-20261225-01/stopped-preflight.json)

| Result | Evidence |
| --- | --- |
| PASS | Both simulated balances were 20 USDT and combined exposure and reserves were zero. Operator policy revision 1 enforced 30 minutes, two entries and NORMAL 1×. Futures entries were parked because fresh reviewed terms were unavailable. The combined USD 50 cap and live lock were active. |
| PASS | The stopped application exposed its engine RSS and host resources. Available RAM was 1.994 GiB immediately before launch and 1.661 GiB at the stopped check at 21:07:04 UTC. The stopped host CPU and engine RSS then read 32.4% and 88.9 MiB. The application retains its 1.5 GiB RAM and sustained 85% CPU Stop limits. |
| PASS | The operator started once. ETHUSDT connected and synchronized. The application saved four Spot catalogue receipts and the largest completed screening pass reached 93 of 93 eligible rows. Saved detailed evaluations covered 44 instruments. ETHUSDT reported all six strategies and all six timeframes. Ten observed conditional Futures evaluations remained advisory because Futures was parked. |
| PASS | Scheduled publisher reads made three checks per configured source. Federal Reserve, NVIDIA and AWS responded. SEC and Ethereum Foundation were unavailable. No qualifying publisher event was observed. |
| PASS | The 142 RUNNING samples showed a 1.820 GiB memory floor, 64.3% peak sampled CPU and 235.7 MiB peak engine RSS. Sampling began at 21:08:02.142 UTC, 31.870 seconds after RUNNING. No resource Stop or sampler fault was observed. |
| FAIL | The 30-minute acceptance stopped early. After RUNNING at 21:07:30.272 UTC, RECOVERY REQUIRED was first sampled at 21:22:16.856 UTC, an elapsed 14m 46.584s. The reported cause was loss of fresh session market data. ETHUSDT was the only active engine subscription, its last recorded watchlist book observation was 21:22:13.172 UTC, and the exact endpoint or disconnect cause was unavailable. The timer and entry cap did not trigger the Stop. |
| PASS | Enter requested shutdown in the original launcher. The process exited with code 1 for the persisted recovery latch. Port 5173 and both SQLite writer markers released. Read-only reopen preserved both latches, both 20 USDT balances and zero positions, receipts, reservations, fees, funding and realized P&L. The session-wide recovery action also latched the parked Futures runtime. |
| NOT OBSERVED | Natural timed Stop, dynamic Spot rotation, attributable news reactions, eligible entries, SL/TP activation, exits, closed trade profitability and Futures execution. |

The local sampler used read-only `/api/terminal`, `/api/health` and `/api/terminal/research` projections. No latch reset, private Binance request, order or retry was performed. The waiting Spot watchlist retained the `Breakout v1` fallback label with no active entry level. The strategy screen independently recorded all six families. [Session samples](../tmp/continuous-guarded-acceptance-20261225-01/supervised.ndjson) · [Final local API evidence](../tmp/continuous-guarded-acceptance-20261225-01/final-api-state.json) · [Reconciliation](../tmp/continuous-guarded-acceptance-20261225-01/acceptance-summary.json)

## Continuous guarded research and trading intelligence

Development base `0566a55` plus the preserved Task 1 working tree. Thirteen distinct engine cases and five dashboard cases passed in focused serial runs. Fixtures used temporary isolated SQLite ledgers, injected clocks, deterministic books and mocked public feeds. Public documentation was checked for publisher endpoints. No Binance market session, private request, real order, dashboard build or supervised paper run was started.

| Result | Evidence |
| --- | --- |
| PASS | The actual continuous scanner waits for one causal higher-timeframe frame before guarded 15m entry, retains the timestamped context, and discards expired setups. Previous UTC day levels exclude forming and future candles and reject gapped history. |
| PASS | Publisher intake is bounded and deduplicated. SQLite reopen preserves validated attribution and measured 1m, 5m, 15m and 1H reactions. Incomplete volume windows stay unavailable. A verified adverse reaction becomes usable only at its observation time. |
| PASS | Flat Spot rotation closes the old feed before opening a replacement. With retained inventory, rotation leaves the feed in place. Manual experimental admission, session count and settled P&L use the existing session and portfolio boundaries. |
| PASS | Isolated LONG and SHORT fixtures use the existing Futures risk, fill and settlement path at NORMAL 1×. Continuous fixtures persist a tightened stop, charge the fixture funding event, handle partial reductions and verify the same ledger on reopen. |
| PASS | Dashboard fixture checks cover the continuous controls, recorded session closes and source-attributed evidence. All affected package typechecks pass. |
| NOT OBSERVED | Supervised publisher coverage, Binance-wide cadence and host resource use, live-data guarded fills, continuous profitability, independent approval credit and Production readiness. Sources without verified feed access still use the reviewed receipt inbox. |

Focused commands ran from the corresponding app directories. Shared types, engine and dashboard ran `node ./node_modules/typescript/bin/tsc --noEmit` serially.

```powershell
# apps/market-engine
node ./node_modules/vitest/vitest.mjs run --maxWorkers 1 --no-file-parallelism src/research/research.test.ts src/sessions/paper-session.test.ts src/spot/spot-paper-runtime.test.ts src/futures/futures-paper-runtime.test.ts src/market/continuous-catalogue.test.ts -t 'previous-day levels|persists attributed news|bounds Global Crypto|continuous experimental|rotates a flat Spot|settles isolated guarded|refreshes independent'
node ./node_modules/vitest/vitest.mjs run --maxWorkers 1 --no-file-parallelism src/research/research.test.ts -t 'actual continuous guarded scanner'
node ./node_modules/vitest/vitest.mjs run --maxWorkers 1 --no-file-parallelism src/research/research.test.ts src/spot/spot-paper-runtime.test.ts src/futures/futures-paper-runtime.test.ts -t 'actual continuous guarded scanner|settles isolated guarded|settles .*guarded Spot'
# apps/dashboard
node ./node_modules/vitest/vitest.mjs run --maxWorkers 1 --no-file-parallelism src/pages/TradingTerminal.test.tsx src/pages/StrategyResearch.test.tsx -t 'continuous duration|continuous guarded research|renders|attributes'
```

The 15m experimental evidence remains a separate cohort from approvals scoped to 1m. Start with an isolated, operator-controlled 30-minute acceptance run and review any fills before assigning approval credit. [Operator instructions](TRADING_SESSION_RUNBOOK.md#continuous-guarded-paper-research) · [Federal Reserve publisher feeds](https://www.federalreserve.gov/feeds/feeds.htm) · [SEC publisher feeds](https://www.sec.gov/files/about/secrss.shtml)

## Continuous approved paper runtime

Development base `0566a55` with local changes. Eight distinct focused engine cases and three dashboard cases passed serially. Shared types, engine and dashboard `node ./node_modules/typescript/bin/tsc --noEmit` passed. The checks used temporary SQLite fixtures, injected product stubs and mock public responses. No exchange requests, real session, authenticated access, dashboard build or prior ledger writes were performed.

| Result | Evidence |
| --- | --- |
| PASS | Mocked Binance batches refresh at four minutes, coalesce concurrent calls and expire after five minutes. A Futures request failure leaves current Spot evidence usable. Explicit, funded Spot scopes are selected and unapproved or unfunded ones are excluded. |
| PASS | The session waits for manual Start, keeps the saved entry cap, uses the chosen deadline, preserves Spot when healthy flat Futures is parked, and retains the existing recovery block for exposure. Scope checks keep approved paper, experimental research, account-only, preview and Production separate. |
| PASS | A revised approved Futures setup settles through the existing executor, may enter again on a distinct confirmed candle, rejects a duplicate and remains closed when eligibility is unavailable. This is fixture evidence. |
| PASS | Dashboard controls show the 30, 60 and 120-minute choices and Manual Stop when allowed, and leave the fixed count blank when no cap is selected. Existing bounded research controls still pass. |
| NOT OBSERVED | Production-sized live catalogue coverage, runtime feed stability or resource use over a full window, supervised fills, realized profitability and readiness for live trading. |

Focused commands ran from the respective package directories.

```powershell
# apps/market-engine
node ./node_modules/vitest/vitest.mjs run --maxWorkers 1 --no-file-parallelism src/market/continuous-catalogue.test.ts src/sessions/paper-session.test.ts src/futures/futures-paper-runtime.test.ts -t 'refreshes independent|continuous Spot|parks only flat|continues approved Futures|counts committed|locks both products'
node ./node_modules/vitest/vitest.mjs run --maxWorkers 1 --no-file-parallelism src/market/continuous-catalogue.test.ts src/api/server-config.test.ts -t 'refreshes independent|requires explicit continuous'
node ./node_modules/vitest/vitest.mjs run --maxWorkers 1 --no-file-parallelism src/futures/futures-paper-runtime.test.ts -t 'opens only a flat parked'
# apps/dashboard
node ./node_modules/vitest/vitest.mjs run --maxWorkers 1 --no-file-parallelism src/pages/TradingTerminal.test.tsx -t 'continuous duration|labels the isolated|one paper session control'
```

## Binance connectivity egress-IP diagnostic

Development HEAD `0566a55` with uncommitted test and documentation updates on 2026-12-25 UTC. This batch added only read-only account connectivity diagnostics and focused offline tests; no authenticated Binance request, build, launch or ledger write ran.

| Result | Evidence |
| --- | --- |
| PASS | Engine typecheck: `pnpm --config.verify-deps-before-run=false --filter @arbix/market-engine typecheck`; shared types typecheck: `pnpm --config.verify-deps-before-run=false --filter @arbix/shared-types typecheck`. |
| PASS | Dashboard typecheck: `pnpm --config.verify-deps-before-run=false --filter @arbix/dashboard typecheck`. |
| PASS | Focused serial engine command `node ./node_modules/vitest/vitest.mjs run src/sessions/binance-read-only-account.test.ts src/sessions/binance-private-rest.test.ts src/api/server-config.test.ts src/portfolio/paper-operator-settings.test.ts src/spot/spot-paper-runtime.test.ts src/sessions/paper-session.test.ts --maxWorkers=1 --no-file-parallelism` from `apps/market-engine` passed 76 cases in 6 files. Coverage includes explicit operator lookup, automatic structured `-2015` detection with fixed sanitized diagnostics and no signed retry, diagnostic cooldown, failure sanitization, loopback endpoint scope, independent guarded Spot research without private Futures account evidence, and unchanged account refresh/cooldown behavior. |
| PASS | Dashboard command `node ./node_modules/vitest/vitest.mjs run src/pages/TradingTerminal.test.tsx --maxWorkers=1 --no-file-parallelism` from `apps/dashboard` passed 20 cases, including the explicit public egress action, automatic `-2015` display, fixed lookup-failure display and allowlist/credential/permission warning. |
| NOT RUN | Real public-IP lookup, authenticated Binance account refresh, browser visual review, dashboard bundle preparation, application launch and live allowlist comparison. The diagnostic was verified with injected fetch stubs only; credentials and financial ledgers were untouched. |

## Integrated guarded refresh blocked on XAUTUSDT account read

Development base `6e9ebc2` with local changes on 2026-12-24 UTC. The 2026-12-23 integrated preflight was treated as expired; no session was started.

| Result | Evidence |
| --- | --- |
| PASS | `pnpm --config.verify-deps-before-run=false --filter @arbix/market-engine exec node --import tsx src/api/prepare-dashboard.ts --verify` verified `build-vi5xj5`; no rebuild ran. |
| PASS | PID `3984` was absent, no `node.exe` process was running and port 5173 had no listener. `recover:writer-lock --local` recovered both stale writer locks for absent PID `3984`; recovery sidecars were preserved and the ledger DB/WAL SHA-256 values did not change. |
| PASS | `node tmp/guarded-integrated-reviewed/Capture-IntegratedRefresh.mjs` saved nine bounded HTTP 200 receipts under `tmp/guarded-integrated-reviewed/public-2026-12-24T18-57-04-773Z`, observed 18:57:05.620–18:57:07.305 UTC. The 300-second public expiry was `2026-12-24T19:02:05.620Z`–`19:02:07.305Z`. |
| PASS | The existing public Futures collector produced `tmp/usdm-xaut-20261225-preflight/capital-report.json` at 18:57:22.542 UTC. XAUTUSDT remained the candidate with compatible 0.002 at 1×, 7.23922 USDT gross, 7.246709207640728 USDT required cash and 0.079901407640728 USDT stressed loss; screen expiry `2026-12-24T19:02:19.066Z`. |
| FAIL | Three account-only viewer attempts using the existing masked read-only workflow were each rejected by the Binance permission check with HTTP 400 / code `-2015` for XAUTUSDT. No account snapshot, commission rate or leverage bracket was returned, so no fresh `account-bracket-*.json` receipt exists. |
| NOT RUN | `Prepare-AlternativeInputs.mts`, input installation, integrated launch on port 5173 and manual Start. The launch directory retains the expired 2026-12-23 inputs; both original ledgers and their financial records were preserved. |
| BLOCKED | All 300-second public evidence had expired by the final 19:02:39 UTC sample. Port 5173 and Node processes were released, both writer-lock files were absent, and available RAM was 1.67 GiB of 11.68 GiB (below the 2.5 GiB target and above the 1.5 GiB hard gate). |

Commands actually run from the checkout root included:

```powershell
pnpm --config.verify-deps-before-run=false --filter @arbix/market-engine exec node --import tsx src/api/prepare-dashboard.ts --verify
pnpm --config.verify-deps-before-run=false --filter @arbix/market-engine exec node --import tsx src/persistence/recover-writer-lock-cli.ts --local <absolute-launch-dir>\integrated-spot.sqlite
pnpm --config.verify-deps-before-run=false --filter @arbix/market-engine exec node --import tsx src/persistence/recover-writer-lock-cli.ts --local <absolute-launch-dir>\integrated-futures.sqlite
node tmp/guarded-integrated-reviewed/Capture-IntegratedRefresh.mjs
pnpm --config.verify-deps-before-run=false --filter @arbix/market-engine exec node --import tsx src/futures/capture-futures-capital.ts ../../tmp/usdm-xaut-20261225-preflight
POST /api/terminal/binance-account/usdm/refresh {"symbol":"XAUTUSDT"} (account-only viewer, three attempts)
```

## ETH/XAUT integrated guarded preflight refresh and readiness

Development base `6e9ebc2` with local changes. On 2026-12-23 at 19:43:07–19:44:05 UTC, the expired ETHUSDT Spot and XAUTUSDT Futures preflight was refreshed without repeating the Binance-wide Spot screen, rebuilding `build-vi5xj5`, changing safeguards or modifying the ledgers. The bounded local Node capture saved nine HTTP 200 receipts under `tmp/guarded-integrated-reviewed/public-2026-12-23T19-43-07-383Z`; initial Futures requests timed out and were retried successfully. The prior evidence under `public-2026-12-23T19-32-44-659Z` and its Binance-wide screen remain preserved. No product source edits, bundle preparation or tests ran. [Public receipts](../tmp/guarded-integrated-reviewed/public-2026-12-23T19-43-07-383Z/receipts.json) · [Preflight result](../tmp/guarded-integrated-reviewed/public-2026-12-23T19-43-07-383Z/preflight-result.json) · [Launch directory](../tmp/guarded-integrated-eth-20261224)

| Result | Evidence |
| --- | --- |
| PASS | The preserved Binance-wide screen still supports ETHUSDT as the only liquid fee-supported Spot alternative under `standard-estimate` (SOLUSDT fee-scope-blocked; XRPUSDT failed stressed loss). The fresh 12 USDT buy filled 0.0079 ETH at 1516.25 for 11.978375 USDT; base buy fee 0.0000079 ETH, net 0.0078921 ETH, legal 0.0001-step exit 0.0078 ETH, remainder 0.0000921 ETH. Current exit fee-net loss 0.16352968 USDT is below 0.30 USDT. |
| PASS | ETHUSDT strategy-stop checks under the unchanged 0.30 USDT guard: mean-reversion 80 bps = 0.28142566 USDT and momentum 95 bps = 0.29911396 USDT fit; trend-following 100 bps = 0.30503603 USDT, breakout/SMC 120 bps = 0.32864639 USDT and volatility 160 bps = 0.3757892 USDT remain runtime-denied. No safeguard was weakened. |
| PASS | XAUTUSDT supported 0.002 per direction at NORMAL 1×. Gross was 7.1849217851 USDT; conservative required cash 7.2137764309903 USDT and stressed loss 0.216832199788516 USDT. The reviewed tier from 18:30:53.562 UTC covered the size at 1% maintenance; `fundingInfo` and six regular receipts confirmed a four-hour cadence; standard fees were 0.02% maker / 0.05% taker. Combined modeled exposure 19.1632967851 USDT is under USD 50. |
| PASS | The refreshed `catalogue.json`, `futures-research.json` and `preflight-result.json` were installed, stale writer locks recovered for absent PID 21560, and the stopped server relaunched with the same integrated profile. The official same-origin `POST /api/terminal/session/reset` cleared the flat recovery latch; both existing ledgers stayed at 20 simulated USDT with zero exposure. Running catalogue observedAt values were Spot 19:43:08.134 UTC and USDⓈ-M 19:44:00.069 UTC. `build-vi5xj5` was preserved. |
| PASS | Terminal at HTTP 200 returned STOPPED, both controls unlatched and `canStart: true`, exposure 0, balances 20/20, live disabled, integrated true, 3-minute/1-entry defaults, risk budget 40, correlated limit 50 and remaining loss 2. Preflight RAM was 2.833 GiB. The 19:46:46 UTC sample dipped to 2.465 GiB engine-reported / 2.421 GiB Windows, still above the 1.5 GiB hard gate but below the 2.5 GiB target, then recovered to 2.780 GiB engine-reported / 2.782 GiB Windows (2.738 GiB Node) at 19:47:32 UTC, above the 2.5 GiB target. |
| NOT OBSERVED | Manual operator Start, feeds, entries, fills, fees, exits and graceful Stop. Manual Start was not triggered. Fresh inputs expire at 2026-12-23T19:48:08.134Z; refresh before a later Start. |

Commands actually run from the checkout root:

```powershell
$dir = (Resolve-Path 'tmp\guarded-integrated-reviewed\public-2026-12-23T19-43-07-383Z').Path
$bracket = (Resolve-Path 'tmp\usdm-xaut-20261224-preflight\account-bracket-1798050653562.json').Path
node tmp/guarded-integrated-reviewed/Capture-IntegratedRefresh.mjs
node tmp/guarded-integrated-reviewed/Retry-AlternativeFutures.mjs $dir
pnpm --config.verify-deps-before-run=false --filter @arbix/market-engine exec node --import tsx ../../tmp/guarded-integrated-reviewed/Prepare-AlternativeInputs.mts $dir $bracket
pnpm --config.verify-deps-before-run=false --filter @arbix/market-engine recover:writer-lock --local <absolute-launch-dir>\integrated-spot.sqlite
pnpm --config.verify-deps-before-run=false --filter @arbix/market-engine recover:writer-lock --local <absolute-launch-dir>\integrated-futures.sqlite
```

## ETH/XAUT integrated guarded preflight and prepared launch

Development base `6e9ebc2` with local changes. On 2026-12-23 the local Node transport captured fresh bounded Binance public inputs under `tmp/guarded-integrated-reviewed/public-2026-12-23T19-32-44-659Z`. The initial Futures requests timed out and were retried successfully; all 12 receipts are HTTP 200. The scratch generator reused the existing catalogue, fee, fill, grid, capital-screen and risk calculations. No product source edits, tests or repeated audits ran. [Public receipts](../tmp/guarded-integrated-reviewed/public-2026-12-23T19-32-44-659Z/receipts.json) · [Preflight result](../tmp/guarded-integrated-reviewed/public-2026-12-23T19-32-44-659Z/preflight-result.json) · [Launch directory](../tmp/guarded-integrated-eth-20261224)

| Result | Evidence |
| --- | --- |
| PASS | The Binance-wide Spot screen normalized 1,389 markets and evaluated 35 liquid USDT rows. ETHUSDT, SOLUSDT and XRPUSDT were included without a preferred-coin shortcut. ETHUSDT was selected as the liquid fee-supported alternative under the existing `standard-estimate` profile; SOLUSDT is fee-scope-blocked and XRPUSDT failed stressed loss. |
| PASS | ETHUSDT's 12 USDT strategy-budget buy filled 0.0079 ETH at 1516.67 for 11.981693 USDT. The base buy fee was 0.0000079 ETH; net inventory was 0.0078921 ETH and the legal 0.0001 step exit was 0.0078 ETH, leaving 0.0000921 ETH remainder. Current exit fee-net loss was 0.16357495 USDT, below 0.30 USDT. |
| PASS | ETHUSDT strategy-stop checks under the unchanged 0.30 USDT guard: mean-reversion 80 bps = 0.28154886 USDT; momentum 95 bps = 0.29923715 USDT. Trend-following 100 bps = 0.3050813, breakout/SMC 120 bps = 0.32869167, and volatility 160 bps = 0.3759124 are runtime-denied for those signals. No safeguard was weakened. |
| PASS | XAUTUSDT supported 0.002 per direction at NORMAL 1×. Gross was 7.1845977433 USDT; conservative required cash was 7.2134510878379 USDT and stressed loss was 0.216822421502628 USDT. The reviewed tier from 18:30:53.562 UTC covered the size at 1% maintenance; `fundingInfo` and six regular receipts confirmed a four-hour cadence; standard fees were 0.02% maker / 0.05% taker. Combined modeled exposure was 19.1662907433 USDT under USD 50. |
| PASS | RAM was 2.643 GiB during preflight and 2.747 GiB on Windows / 2.730 GiB Node immediately before launch, above the 2.5 GiB target. The canonical verifier reported changed inputs for `build-e7sGLS`; preparation ran once and published `build-vi5xj5`, then the second verifier pass succeeded. Port 5173 was free. |
| PASS | The integrated guarded profile launched on `http://127.0.0.1:5173/` with `ARBIX_GUARDED_RESEARCH_SPOT=ETH`, `ARBIX_GUARDED_RESEARCH_FUTURES=XAUT`, `ARBIX_FUTURES_FEES=standard-estimate`, `ARBIX_BINANCE_ACCOUNT_READ_ONLY=0`, `ARBIX_LIVE_TRADING=0`, `MAX_SAFETY_CAPITAL_LIMIT=50`. The terminal returned HTTP 200: STOPPED, zero exposure, 20 simulated USDT on each product, live disabled, combined limit 50, 3-minute/1-entry defaults and `integrated: true`. |
| NOT OBSERVED | Manual operator Start, running feeds, engine/browser memory during a trial, entries, fills, fees, exits and graceful Stop. Manual Start was not triggered. Reviewed inputs expire at 2026-12-23T19:37:47.498Z; refresh before a later Start. |

Commands actually run from the checkout root:

```powershell
$dir = (Resolve-Path 'tmp\guarded-integrated-reviewed\public-2026-12-23T19-32-44-659Z').Path
$bracket = (Resolve-Path 'tmp\usdm-xaut-20261224-preflight\account-bracket-1798050653562.json').Path
pnpm --config.verify-deps-before-run=false --filter @arbix/market-engine exec node --import tsx ../../tmp/guarded-integrated-reviewed/Prepare-AlternativeInputs.mts $dir $bracket
pnpm --config.verify-deps-before-run=false --filter @arbix/market-engine exec node --import tsx src/api/prepare-dashboard.ts --verify
pnpm --config.verify-deps-before-run=false --filter @arbix/market-engine exec node --import tsx src/api/prepare-dashboard.ts
pnpm --config.verify-deps-before-run=false --filter @arbix/market-engine exec node --import tsx src/api/prepare-dashboard.ts --verify
```

## BTC/XAUT integrated guarded preflight

Development base `6e9ebc2` with local changes. On 2026-12-23 UTC, the local Node transport collected and saved nine unsigned Binance HTTP 200 responses for the BTCUSDT Spot and XAUTUSDT USDⓈ-M scope. A separate curl pass returned three valid Spot responses and six Futures connection timeouts. The capture scripts and both receipts remain under the ignored Development directory. The local generator reused the existing normalized catalogue, fee, sizing and risk calculations and returned exit code 1 on the Spot stress and exit-loss denial. It wrote review files with enrollment denied. No tests or application source edits were needed. [Node public receipts](../tmp/guarded-integrated-reviewed/public-2026-12-23T19-19-49-439Z/receipts.json) · [Sizing report](../tmp/guarded-integrated-reviewed/public-2026-12-23T19-19-49-439Z/preflight-result.json)

| Result | Evidence |
| --- | --- |
| PASS | XAUTUSDT was liquid at the sized touch. Public rules, depth and mark supported 0.002 per direction with gross notionals of 7.1816 USDT LONG and 7.18158 USDT SHORT. The mark was 3590.80 and indicative funding was 0.005%. `fundingInfo` and six recent regular receipts showed a four-hour cadence. |
| PASS | The reviewed XAUTUSDT bracket from 18:30:53.562 UTC was within the 24-hour paper terms window. The first tier covered the modeled size at a 1% maintenance rate. No account refresh ran. The expired live commission status was excluded. The standard estimate is 0.02% maker and 0.05% taker. The model charged taker on each leg. A conservative 1× scenario required 7.2104413056 USDT including both taker fees and adverse funding reserve, with 0.2167319616 USDT stressed loss under the 0.50 USDT limit. |
| FAIL | BTCUSDT's 0.00025 BTC modeled buy debited 11.75517 USDT. The 0.10% base-denominated buy fee left 0.00024975 BTC, and the exit grid permitted 0.00024 BTC. The current exit loss of 0.48149417 USDT and stressed loss of 0.6840578 USDT exceeded the 0.30 USDT Spot guard. |
| BLOCKED | Available RAM was 2.162 GiB initially, 2.122 GiB during sizing, and 2.241 GiB at the last check. The requested launch target was 2.5 GiB. The canonical bundle verifier reported changed inputs for `build-e7sGLS`. No replacement bundle was built while launch inputs were blocked. |
| NOT OBSERVED | Integrated launcher, operator Start, engine RSS, browser memory, running host CPU and RAM, entries, exits, receipts, and graceful runtime Stop. Port 5173 remained free and no integrated ledger was created. |

Funding and fee references remain independent of the model. [Binance Futures market data](https://developers.binance.com/en/docs/catalog/core-trading-derivatives-trading-usd-s-m-futures/api/rest-api/market-data#get-funding-rate-info) · [Binance standard fees](https://www.binance.com/en/vip-institutional-services?tab=trader)

## Integrated guarded research and resource gates

Development base `6e9ebc2` with local changes. Checks used Vitest with `run --maxWorkers 1 --no-file-parallelism` and name filters. Each check used mock data, temporary SQLite fixtures or an injected local API. No live ArbiX process was opened.

| Result | Evidence |
| --- | --- |
| PASS | Cases in `sessions/paper-session.test.ts` cover exclusive profile selection, cached host sampling, 85% CPU for ten seconds, the 1.5 GiB threshold, manual resource-blocked Start, preflight revalidation, bounded shared entry counts, and resource or monthly-limit drain. Existing disconnect recovery passed. |
| PASS | The guarded LONG and SHORT cases in `futures/futures-paper-runtime.test.ts` admitted NORMAL 1× fills, held collateral, applied a verified fixture funding event, performed partial reduce-only exits, deduplicated admissions and reconciled the same ledger after reopen. The regular schema refused the research ledger. An existing reviewed-plan case passed. |
| PASS | Both guarded Spot variants in `spot/spot-paper-runtime.test.ts` used the existing IOC, fee and reservation path, retained exposure across interrupted partial exit and reconciled all fills and remainder accounting after reopen. Standard and guarded schema opens remained distinct. |
| PASS | The focused `research/research.test.ts` and `market/binance-market-intelligence.test.ts` cases covered paginated traversal, priority, one integrated detail per tick, abstention on expiration, coalesced REST, reuse of Futures mark and depth, and scoped Spot discovery without a second metadata request. |
| PASS | Three `pages/TradingTerminal.test.tsx` cases verified the unified controls and research label, no automatic Start, and one health request only on operator click. Engine, dashboard and shared-types `node ./node_modules/typescript/bin/tsc --noEmit` checks passed sequentially. |
| BLOCKED | Supervised integrated run preparation needs refreshed and independently reviewed Futures catalogue, applicable maintenance bracket and funding cadence, plus a current verified dashboard bundle and stable host headroom. The prior XAUTUSDT observation sources do not enroll a contract. |
| NOT OBSERVED | Public integrated startup, trial-session engine and dashboard memory, runtime bandwidth or memory savings, qualifying setups, real-data-driven guarded fills, natural Stop, and real-data ledger reconciliation. No exchange request, application launch, dashboard build, public feed or order ran in this batch. |

The previous XAUTUSDT receipt measured system-wide memory and CPU. It did not capture attributable browser or engine memory. This task sampled closed-session host memory at approximately 0.955 GiB available initially and 2.396 GiB available later out of 11.679 GiB. The resource monitor can now provide an on-demand engine RSS measurement. [Previous resource evidence](#xautusdt-supervised-observation-outcome) · [Operator procedure](TRADING_SESSION_RUNBOOK.md#integrated-guarded-spot-and-futures-research)

Historical run entries retain the exact command names and receipt paths used at their recorded checkpoints. Current operators use the canonical dashboard preparation command. [Current commands](CENTRAL_APPLICATION_RUNBOOK.md#prepare-and-launch)

## Repository-wide Binance-only migration

Development base `547b74e` with the existing account-browser changes preserved. Removed the retired default schema from runtime, preserved the original migration definitions and Git checkpoint, and kept the shared writer-recovery checks. The dashboard preparation tests used a mocked compiler and verified the canonical cache, checkout receipt, asset integrity, refusal to rebuild on launch and single-instance guard.

| Focused verification | Result |
| --- | --- |
| Engine serial Vitest across dashboard publication, server config, Spot fees and Binance native execution fixtures | 37 passed |
| SQLite migrations, writer exclusion, recovery and exact decimal persistence | 10 passed |
| Spot configuration, ledger isolation, preview and account allocation filters | 3 passed |
| Futures ledger binding and API ledger data filters | 2 passed |
| Dashboard shared sidebar and emergency control filters | 2 passed |
| Engine and Dashboard `tsc --noEmit`, sequential | Both passed |
| Direct dependencies against lockfile specifiers and installed versions | 22 verified across four manifests |
| Development and Production PowerShell parser, Production bootstrap syntax and AST runtime entry traversal | Passed. The three release entries reach 76 runtime source modules and four external runtime packages. |

The current account viewer was left undisturbed. No dashboard bundle, staged release, market feed, authenticated refresh, paper order or full suite ran. Actual packaging of a new release remains separate from the source-graph check. [Inventory and command details](archive/REPOSITORY_MIGRATION.md)

### Renamed bundle and account-only launch verification

The 2026-12-23 Development worktree used base `547b74e` with the repository migration applied locally. Sent Enter to the previous viewer's verified PowerShell console and confirmed both original processes exited, port 5173 was released and the SQLite checkout guard was free. Ran the canonical `src/api/prepare-dashboard.ts` once. One Vite compilation produced `build-9XXaiT`. A separate `--verify` passed the checkout and artifact receipt. The fresh account viewer served matching HTML, JavaScript and CSS SHA-256 hashes.

The current runtime and built assets had no retired exchange names or endpoint strings. The Production import trace passed across 76 runtime modules. The deny-only startup guard and archives remained intact. The running account-only viewer returned HTTP 404 for `/paper-execution`, `/api/status` and `/api/orderbooks`. Its terminal exposed no paper session or Spot/Futures controls, and Settings returned no policy writer. Signed account reads used the existing local masked credential workflow.

| Scope | Loopback result | Observed and expiry UTC | Account evidence |
| --- | --- | --- | --- |
| Spot, account default | HTTP 200, fresh | 10:56:51.285 to 10:57:51.285 | Available-USDT field and account-default commission present |
| USDⓈ-M, BTCUSDT | HTTP 200, fresh | 10:57:10.253 to 10:58:10.253 | Available-USDT field and leverage brackets present. Separate commission lookup unavailable with upstream HTTP 401 and Binance code `-2015`. |

The commission rejection did not invalidate the Futures wallet snapshot. Its exact cause is unresolved. No credentials, balance values, account rates or raw responses were logged. No retry, permission change, paper ledger, feed, trading action or test-suite run occurred. [Sanitized receipt](../tmp/canonical-binance-account-verification/receipt.json) · [Binance Futures error codes](https://developers.binance.com/en/docs/products/derivatives-trading-usds-futures/error-code)

### Futures commission access diagnosis

Reviewed the existing sanitized receipts, two loopback status GETs and the unchanged read-only account transport at Development base `547b74e` with local migration changes. Spot's recorded refresh returned HTTP 200 with account-default commission and its cached view returned HTTP 200 with the expected stale snapshot. Futures wallet and BTCUSDT leverage bracket evidence also remained in the stale cache, while commission remained unavailable with the recorded upstream HTTP 401 and Binance `-2015`. A previous session returned commission successfully. The receipts do not establish the credential identity or network state across sessions. No authenticated request was repeated.

The account-only gate requires `enableReading` and rejects enabled trade, transfer and withdrawal permissions, including `enableFutures`. It checks the shape of any `ipRestrict` flag Binance reports. It neither supplies an alternate IP nor changes an allowlist. Both Futures contract requests use the same host, key and signer. Their signed query includes `symbol=BTCUSDT`, a per-request Unix timestamp in milliseconds and a 3,000 ms receive window. On a successful commission response, the reader matches the returned symbol and validates the maker/taker decimal fields. The HTTP 401 occurs before that normalization. No evidence of a local request-construction defect was found. Binance documents different codes for invalid timestamps, signatures and symbols. [Futures signing](https://developers.binance.com/en/docs/products/derivatives-trading-usds-futures/general-info) · [Futures commission API](https://developers.binance.com/en/docs/catalog/core-trading-derivatives-trading-usd-s-m-futures/api/rest-api/account) · [Futures error codes](https://developers.binance.com/en/docs/products/derivatives-trading-usds-futures/error-code)

The confirmed limitation is endpoint-specific access for the current launch. Binance's error does not distinguish key, IP or permission, and it does not prove that the endpoint requires Futures trading permission. No code, account permissions, credentials, builds or processes changed. No tests or typechecks reran. [Operator procedure](BINANCE_READ_ONLY_ACCOUNT.md#btcusdt-futures-commission-denied-with--2015)

### Futures fee fallback

Development base `547b74e` with local migration and fee changes. Binance's published USDⓈ-M USDT fee table shows 0.02% maker and 0.05% taker for Regular Users. The versioned standard model assumes no VIP or discount. The paper engine and replay cross executable depth and price both legs as taker fees in USDT. Recorded settlement and account commission remain separate. [Binance fee table](https://www.binance.com/en/vip-institutional-services?tab=trader) · [Configuration](FUTURES_PAPER_RUNBOOK.md#futures-paper-and-replay-fees)

| Result | Evidence |
| --- | --- |
| PASS | Resolver fixtures verified exact-contract account precedence, expiry and fallback, explicit estimates, and rejection of ambiguous configuration. |
| PASS | Engine fixtures verified missing-fee catalogue and admission denial, matching the reviewed taker rate, fee-inclusive sizing, pinned fees across position lifecycle and restart, partial reduce-only fills, funding deduplication, and modeled net ranking and replay. |
| PASS | Account API fixture preserved the upstream HTTP 401 / `-2015` unavailable state with a separate estimate, and used a subsequent fresh matching response for the paper cost model. Dashboard fixtures distinguished the two. |
| NOT OBSERVED | New authenticated commission, real settled fees, served browser changes or supervised Futures execution. The last upstream rejection remains unresolved. |

Focused serial commands from the respective app directories passed with 14 engine cases and 3 dashboard cases. The one-case admission regression also passed independently. An earlier engine run exposed a test clock mismatch in the account fixture and passed after the fixture used the injected observation clock. The 14-case engine filter passed again with the confirmed fee-table source. Typechecks passed sequentially for the engine, dashboard and shared types. `node --check scripts/production-bootstrap.mjs` passed. No build, application restart, exchange API request, permission change or trading occurred.

```powershell
# apps/market-engine
node ./node_modules/vitest/vitest.mjs run src/config/futures-fees.test.ts src/futures/futures-paper-runtime.test.ts src/research/research.test.ts src/sessions/binance-read-only-account.test.ts src/market/binance-catalogue.test.ts --maxWorkers=1 --no-file-parallelism -t 'current account rates|ambiguous operator|missing Futures fee|fee-inclusive LONG|authoritative funding|exposes a paper-only|modeled net economics|replays Spot and Futures|required Futures mark|read-only requirement|research, risk and durable|current versioned research|account defaults if|scope while preserving|explicit Futures fees'
node ./node_modules/vitest/vitest.mjs run src/futures/futures-paper-runtime.test.ts --maxWorkers=1 --no-file-parallelism -t 'blocks missing Futures fee evidence'
node ./node_modules/typescript/bin/tsc --noEmit
# apps/dashboard
node ./node_modules/vitest/vitest.mjs run src/pages/TradingTerminal.test.tsx --maxWorkers=1 --no-file-parallelism -t 'standard estimate independently|looks up Binance Futures|manual Binance balance refresh'
node ./node_modules/typescript/bin/tsc --noEmit
# packages/shared-types
node ../../apps/market-engine/node_modules/typescript/bin/tsc --noEmit
```

### First supervised BTCUSDT Futures observation preparation

Development base `6e9ebc2`, local date 2026-12-24. An empty Futures plan list previously blocked runtime Start even with automation off. Added an explicit single-contract observation scope that refuses plans, terms and automation, uses the existing synchronized public sampler, and preserves the full execution admission path. The observation market detail channel opens only during the manually started session. Short exchange clock lead is awaited in the observation sampler within 1,500 ms. Standard runtime age and future-time checks still apply.

| Result | Evidence |
| --- | --- |
| PASS | Port 5173 was free before launch. The existing receipt was stale. One canonical build and separate verification produced `tmp/arbix-dashboard/build-5FPrTD`. The stopped Futures page returned HTTP 200 with matching bundle asset. |
| PASS | The launch scoped five bounded unsigned Binance REST reads to BTCUSDT evidence. All returned HTTP 200. The mark was 46,925.84178411 USDT at 18:00:38 UTC on 2026-12-23. Funding was +0.0100%, with an eight-hour cadence and next funding at 00:00 UTC. The 0.001 BTC lot and 50 USDT minimum notional required 0.002 BTC at sampled depth in either direction. Executable notionals were 93.8354 USDT LONG and 93.8352 USDT SHORT. Estimated entry fees were 0.0469177 and 0.0469176 USDT. Even at NORMAL's 2× ceiling, nominal margin and entry fee alone would require about 46.96 USDT. The combined 50 USDT gross cap also denies both. |
| PASS | At 18:01:42 UTC, loopback showed STOPPED, 20 USDT balance and available margin, zero fills, fees, funding, exposure and reservations, Futures automation off, no Spot profile, live disabled and read-only account refresh off. The fee projection showed the sourced Binance standard estimate. Available system RAM was 2.232 GiB. |
| PASS | Three focused serial fixtures and the engine typecheck passed. Coverage includes manual Start, market readiness, three-minute timer, zero ledger activity, contradictory configuration rejection before ledger creation and strict bracket enforcement on the execution path. |
| NOT OBSERVED DURING PREPARATION | The prior account bracket expired at 10:35:13 UTC on 2026-12-23. No renewed account read was authorized. Bracket-based liquidation and settled funding remain unavailable. |

No Start request was sent during preparation. The flow used only public REST. No account refresh, new credentials, order, automation or retry of a market session occurred. [Public market endpoints](https://developers.binance.com/en/docs/catalog/core-trading-derivatives-trading-usd-s-m-futures/api/rest-api/market-data) · [Scoped preflight](../tmp/usdm-observation-20261224-btc-launch/preflight.json) · [Stopped receipt](../tmp/usdm-observation-20261224-btc-launch/stopped-receipt.json)

```powershell
# apps/market-engine
node ./node_modules/vitest/vitest.mjs run src/futures/futures-paper-runtime.test.ts --maxWorkers=1 --no-file-parallelism -t 'single public observation|rejects observation|normalizes public REST'
node ./node_modules/typescript/bin/tsc --noEmit
```

### First supervised BTCUSDT Futures observation outcome

The operator clicked Dashboard Start once. RUNNING began at 18:02:23.815 UTC on 2026-12-23 with a 180-second deadline and one entry slot. The first sampled RECOVERY_REQUIRED state was at 18:04:51.424 UTC, 147.609 seconds after RUNNING began and 32.391 seconds before the timer. The last RUNNING sample was at 18:04:47.016 UTC. No operator or resource Stop was recorded by the monitor. [Session observations](../tmp/usdm-observation-20261224-btc-launch/observed-session.json)

| Result | Evidence |
| --- | --- |
| PASS | Real Futures runtime startup, public BTCUSDT market observation and fresh derived fields were observed. Eight of nine detailed samples had fresh live depth. Each detailed sample had 90 fresh candles, ready indicators, ready SMC structure and a LOW_VOLATILITY regime. Seven included public mark, open interest and a funding estimate of +0.0100%. |
| PASS | The six strategy families returned 54 abstentions across nine samples. In 48 evaluations the technical entry conditions did not qualify. Six cited missing closed candle or executable book evidence. Zero entries, exits or exposure were observed. |
| PASS | Fifty host resource samples starting around 44 seconds after RUNNING showed a minimum 1.827 GiB available RAM and maximum 52.0% CPU. The resource monitor did not request Stop. |
| FAIL | The three-minute timer did not complete. The runtime reported **Public Futures mark, depth or rules are unavailable** and latched RECOVERY_REQUIRED. The error path combines transport, shape and synchronization failures. The receipt does not identify the failing endpoint, response status or exact cause. No retry or reset was performed. |
| PASS WITH LATCH RETAINED | Enter in the original launcher performed teardown. Exit code 1 reported the durable runtime latch. Node PID 3188, port 5173 and the SQLite writer marker released. Read-only SQLite quick check passed and the isolated Futures schema contained a 20 USDT wallet, zero positions, zero fill or funding receipts, zero fees and realized P&L, and persisted `latched` control. The last API view showed zero reservations. [Ledger reconciliation](../tmp/usdm-observation-20261224-btc-launch/reconciled-ledger.json) |
| NOT OBSERVED | Natural timed Stop, a qualifying directional setup, real execution, actual funding debit or liquidation parity. The sampled decisions were all abstentions and the legal-size rejection applied in both directions during preflight. |

The observation and safety response are evidenced. Supervised timed-session and Futures execution acceptance remain open. The code path reports the failed market input group without a sanitized substage. Add bounded source and error-category evidence before another separately approved observation. Preserve the original ledger and its recovery latch.

### Futures recovery and capital screen

Development base `6e9ebc2` with local changes. The previous generic error only places the failure in the Futures adapter's public market read and normalization path. Candle collection does not call the runtime latch. The source distinguishes the later runtime freshness check. The exact failed historical endpoint, status and data are **UNKNOWN**. No source response or request replay can recover that missing evidence.

| Result | Evidence |
| --- | --- |
| PASS | Deterministic fixtures verified sanitized network, timeout, HTTP and invalid-response classification, stale capital denial, 1× screening, Settings rejection, recovery after a new fresh sample, timed Stop during a transient outage and latch retention after bounded attempts. Existing funding recovery and public Futures market projection passed. |
| PASS | Public collection used four universe batches and three shortlist candle reads. From 983 reported USDⓈ-M records the collector evaluated 923 USDT contracts, with 94 capital-compatible, 804 rejected and 25 unavailable. XAUTUSDT, PAXGUSDT and TRXUSDT passed closed-candle checks. XAUTUSDT ranked first. At capture XAUTUSDT required 0.002 quantity, 7.18047450316 USDT gross and initial margin at 1×, 7.18805349399940958 USDT cash including estimated fees and funding reserve, and 0.07940373587100958 USDT stressed loss. The maximum 1m candle range in the 20-candle check was 7.1025 bps. The screen is timestamped and expires. |
| PASS | Markets and Futures project the read-only screen and rejection details. One canonical build, `build-e7sGLS`, passed independent bundle verification. The original failed-trial ledger hash still matches the read-only reconciliation. |
| NOT OBSERVED | A new supervised session, successful live public recovery, timed Stop on live data, applicable fresh XAUTUSDT bracket, private margin verification and liquidation parity. The next observation manifest is staged with no entry plans. |

The engine filter passed 11 focused cases and the dashboard filter passed three. The capital and dashboard rendering cases passed again after adding screen expiry. Typechecks passed sequentially for engine, dashboard and shared types. The initial checks identified fixture and funding-recovery compatibility issues that were corrected before the passing run. Public metadata and strategy readiness remain separate from execution eligibility. [Capital report](../tmp/usdm-capital-20261224-review/capital-report.json) · [Official public REST contracts](https://developers.binance.com/en/docs/catalog/core-trading-derivatives-trading-usd-s-m-futures/api/rest-api/market-data)

```powershell
# apps/market-engine
node ./node_modules/vitest/vitest.mjs run src/futures/futures-paper-runtime.test.ts src/market/futures-capital-screen.test.ts src/market/binance-market-intelligence.test.ts --maxWorkers=1 --no-file-parallelism -t 'single public observation|rejects observation|bounded resampling|sanitized Futures transport|normalizes public REST|authoritative funding|BTC minimum legal size|executable liquidity, funding|bounded public USDT Futures|independent product ticker'
node ./node_modules/typescript/bin/tsc --noEmit
# apps/dashboard
node ./node_modules/vitest/vitest.mjs run src/pages/BinanceMarkets.test.tsx src/pages/TradingTerminal.test.tsx --maxWorkers=1 --no-file-parallelism -t 'capital rejection|ticker provenance|standard estimate independently'
node ./node_modules/typescript/bin/tsc --noEmit
# packages/shared-types
node ../../apps/market-engine/node_modules/typescript/bin/tsc --noEmit
```

### XAUTUSDT supervised observation preflight

Development base `6e9ebc2` with local changes. The operator refreshed the existing read-only viewer. The scoped loopback account response was fresh at capture. XAUTUSDT maker and taker fractions were `0.0002` and `0.0005`. The first applicable tier spans 0 to 5,000 USDT with a 1% maintenance margin rate, no cumulative adjustment and no account notional coefficient. Actual available USDT was zero. The paper profile reuses the exact observed fractions as a sourced model after the account viewer exits. The account's live freshness label and balances do not transfer into the paper profile.

| Result | Evidence |
| --- | --- |
| PASS | The final public screen at 18:32:59 UTC on 2026-12-23 required 0.002 XAUT at the verified market grid, 7.17562 USDT gross and initial margin at 1×, 7.18319386691 USDT modeled fee-inclusive cash, 0.0072114981 USDT estimated round-trip fees and 0.07935006691 USDT stressed loss. The sampled gross is within the first bracket and implies 0.0717562 USDT modeled maintenance margin. |
| PASS | The public screen confirmed adequate size at the best bid and ask, 0.0279 bps spread and 7.3022 bps maximum closed-candle range in the shortlist window. The public evidence refresh preserved the first capture in a separate directory. |
| PASS | One focused regression confirmed that the Futures analytics sample uses the legal minimum notional quantity when it exceeds the exchange lot minimum and suppresses the expired screen's sample. This lets eligible advisory setups use the correct depth and fee basis. |
| PASS | After the operator closed the account-only viewer, the canonical verification accepted existing bundle `build-e7sGLS` without rebuilding. The isolated XAUTUSDT profile reported STOPPED, 20 USDT, zero exposure, reservations and fills, automation off, live disabled, and the 50 USDT cap. Spot was inactive. |
| NOT OBSERVED DURING PREPARATION | Operator Start, realized market observations, qualifying setups, paper fills, timed Stop and final reconciliation. The profile has no entry plans. There is no authorization to enable execution. |

The prepared window covered a manual Start before 18:34:55 UTC. Public REST supplied market evidence. The account read was initiated by the operator. Preparation did not submit Start, send orders or use account funds. [Bracket receipt](../tmp/usdm-xaut-20261224-preflight/account-bracket-1798050653562.json) · [Latest public screen](../tmp/usdm-xaut-20261224-start-window/capital-report.json) · [Stopped receipt](../tmp/usdm-xaut-20261224-preflight/stopped-receipt.json)

### XAUTUSDT supervised observation outcome

The operator started once at 18:35:02.476 UTC on 2026-12-23. The three-minute timer set a deadline of 18:38:02.476 UTC with a one-entry limit. Start was seven seconds after the conservative buffer for keeping the static capital snapshot valid throughout the window. The snapshot itself remained valid at Start and throughout the observed run. The independent Futures sampler revalidated public rules, depth and mark at Start and continued sampling. [Observation receipt](../tmp/usdm-xaut-20261224-live-observations/observed-session.json)

| Verdict | Evidence |
| --- | --- |
| PASS | XAUTUSDT entered RUNNING with market readiness. All ten detailed samples had 90 fresh candles, ready indicators and SMC, LOW_VOLATILITY and indicative funding of +0.005%. Eight showed fresh live depth and two showed stale depth. The book analysis used the legal 0.002 XAUT minimum. No Futures runtime endpoint fault or recovery latch was reported. |
| PASS | All six strategies were evaluated in ten samples. There were 60 LONG wait and 60 SHORT wait assessments. Forty-eight evaluations did not meet technical entry conditions. Twelve reported unavailable closed-candle or executable-book evidence. |
| PASS | The resource monitor began 28.673 seconds after RUNNING and sampled 59 times. Available RAM first fell below 1.5 GiB at 18:37:28.409 UTC, when the sample showed 1.4919 GiB. It requested Stop New Entries after 145.933 seconds. SAFE TO EXIT followed about 2.031 seconds later. Minimum sampled RAM was 1.295 GiB and peak sampled CPU was 67.8%. |
| PASS | Enter closed the API and SQLite with exit code 0. Port 5173 and the writer marker released. Read-only SQLite quick check confirmed a 20 USDT wallet and zero positions, fills, fees, funding, reserves and realized P&L. The new ledger persisted `stopped`. The earlier BTCUSDT ledger checksum was unchanged. [Ledger receipt](../tmp/usdm-xaut-20261224-preflight/reconciled-ledger.json) |
| NOT OBSERVED | A qualifying setup, fee-inclusive target or stop scenario, simulated fills, settled funding, or natural three-minute Stop. The memory protection ended the run before the timer. |

No private refresh ran from the paper process. The diagnostic sampler requested only the existing Stop action under the agreed resource threshold. This was one resource-limited observation. Full-duration and paper execution acceptance remain pending.

## Current verification scope

The active product is Binance Spot and USDⓈ-M Futures. Use serial tests for the affected modules and isolated SQLite fixtures wherever a test writes or restarts a ledger. Fixtures are DEMO DATA. Recorded public observations establish only the instruments, behavior and time windows measured. [Repository instructions](../AGENTS.md)

Examples for the current session and terminal paths, from the checkout root.

```powershell
pnpm --filter @arbix/market-engine exec vitest run src/sessions/paper-session.test.ts src/spot/spot-paper-runtime.test.ts src/futures/futures-paper-runtime.test.ts --maxWorkers=1 --no-file-parallelism
pnpm --filter @arbix/dashboard exec vitest run src/pages/TradingTerminal.test.tsx --maxWorkers=1 --no-file-parallelism
pnpm --filter @arbix/market-engine typecheck
pnpm --filter @arbix/dashboard typecheck
```

| Acceptance scope | Required evidence |
| --- | --- |
| Binance catalogue, market data and terminal | Correct product identity, eligibility, bounded data, provenance and freshness. Verify all approved routes through the canonical UI when the work affects them. |
| Supervised paper and recovery | Explicit operator Start, default-off automation, fresh fee and rule evidence, USD 50 combined ceiling, bounded paper admission, protective management, correct settlement, safe Stop and ledger reopen. Spot and Futures require their own market and accounting evidence. |
| Strategy promotion | Independent held-out and reviewed forward paper evidence within the same instrument, strategy version and timeframe. Existing approval and profitability requirements apply. |
| Binance account review | Read-only key permission validation, separately scoped product snapshots, stale-state behavior and audited planning amounts. Account snapshots confer no execution authority. |
| Production or live changes | Separate approval, verified artifact and populated backup, restore and rollback. Live execution is build-locked pending its independent credential, account, protection, reconciliation and recovery acceptance. |

The [historical acceptance archive](archive/TESTING_AND_ACCEPTANCE.md) preserves original results and command receipts from earlier checkpoints. Those receipts apply to their recorded scope.

## Binance read-only account connectivity

Development source at `3a18315` with local changes. Both app typechecks passed. Twelve distinct focused engine cases and five dashboard cases passed. Verification covered the GET allowlist and sign/dispatch fixtures, permission rejection before balance reads, separate Spot/Futures state, Spot fee scope, Futures brackets and single-asset margin, unavailable and stale paths, loopback request scope, revision persistence and real-evidence versus paper-cap isolation. Dashboard cases verified manual refresh, stale display, one fetch per action and the existing Futures chart and navigation behavior. The PowerShell launcher passed parser validation. [Operator guide](BINANCE_READ_ONLY_ACCOUNT.md)

The original three research tape hashes and the guarded paper ledger SHA-256 matched their saved values. No operator credentials were loaded. No private request or trading session was started, and no dashboard build ran. The previous read-only preview remains on port 5173. A supervised operator read is required to verify actual Spot/Futures availability, fees and brackets. The tests verify that an unavailable Futures endpoint leaves execution locked and that insufficient or stale account evidence rejects a new planning amount.

### Spot diagnostics and Futures contract reads

Development base `d2b80c6` with local changes. The running app was inspected using only the two same-origin cached account GETs. Both local endpoints returned HTTP 200. Spot had no snapshot and the prior generic account-read reason. Its wording proves the permission gate had passed for that attempt. The earlier local cooldown path can return before dispatch. The prior reader discarded upstream errors and collapsed transport and normalization failures into the same reason, so the exact Spot cause is **unknown**. The cached USDⓈ-M view was fresh with no commission or bracket. The operator reported zero wallet balances. No account values were collected in the inspection.

Fixed the confirmed normalization gap for Binance-listed non-ASCII Spot assets. Added sanitized stage and HTTP diagnostics, separate local cooldown and exchange backoff, a default `BTCUSDT` Futures contract selection, and distinct unavailable states for commission and brackets. The account readers stay GET-only and permission-first. Fee and bracket fixtures prove contract scope and rejection of mismatched results.

| Working directory | Serial check | Result |
| --- | --- | --- |
| `apps/market-engine` | `node ./node_modules/vitest/vitest.mjs run src/sessions/binance-read-only-account.test.ts src/sessions/binance-private-rest.test.ts --maxWorkers=1 --no-file-parallelism` | 14 passed |
| `apps/dashboard` | `node ./node_modules/vitest/vitest.mjs run src/pages/TradingTerminal.test.tsx --maxWorkers=1 --no-file-parallelism -t 'manual Binance balance refresh\|looks up Binance Futures'` | 2 passed, 14 filtered |
| Both apps, sequentially | `node ./node_modules/typescript/bin/tsc --noEmit` | Both passed |

The running app was left in place. No authenticated refresh, build, trading session or account permission change was made in this task. Spot recovery and real account-specific Futures commission and leverage brackets were **not observed** on the updated source. [Operator checks](BINANCE_READ_ONLY_ACCOUNT.md#diagnose-a-failed-refresh)

### Account precision and commission audit

Development base `9a9f00d` with local changes. The operator reported fresh Spot and USDⓈ-M refreshes. Same-origin cached account GETs then returned HTTP 200 for both products. Both snapshots showed normal expiry at inspection and contained no fee or bracket rejection diagnostic. Verified that the cached Spot account-default maker and taker fields were decimal strings and that the cached USDⓈ-M commission and nonempty leverage tier schedule were both scoped to BTCUSDT. No actual balance, rate, leverage tier values, credentials, signed URLs or raw responses were logged. No new authenticated refresh was sent.

The served source used collapsed-by-default detail panels for the reported tables. Cached evidence rules out missing data for those returned scopes, while the precise state of the operator's earlier browser was not recorded. Updated source opens reported tables by default, keeps missing data explicit, distinguishes omitted or invalid Spot defaults, and renders account decimals without floating-point formatting. Fixtures covered an exact 24-decimal Spot amount and sum, a locked-only dust row, Futures asset and margin precision, zero-asset filtering, and current and stale dashboard availability. Futures asset rows use the existing account response. Settings verification confirmed that new or changed planning allocations require fresh same-product Binance availability. Spot uses free USDT, and single-asset Futures uses the lower of the USDT asset availability and account available margin. Simulated balances cannot authorize a Binance planning allocation.

| Working directory | Focused serial check | Result |
| --- | --- | --- |
| `apps/market-engine` | `node ./node_modules/vitest/vitest.mjs run src/sessions/binance-read-only-account.test.ts --maxWorkers=1 --no-file-parallelism` | 12 passed |
| `apps/market-engine` | `node ./node_modules/vitest/vitest.mjs run src/spot/spot-paper-runtime.test.ts src/portfolio/paper-operator-settings.test.ts --maxWorkers=1 --no-file-parallelism -t 'server-owned Binance\|requires verified available Binance'` | 2 passed, 22 filtered |
| `apps/dashboard` | `node ./node_modules/vitest/vitest.mjs run src/pages/TradingTerminal.test.tsx --maxWorkers=1 --no-file-parallelism -t 'manual Binance balance refresh\|looks up Binance Futures'` | 2 passed, 14 filtered |
| Both apps and `packages/shared-types` | `tsc --noEmit` through the existing local TypeScript compiler, sequentially | All passed |

No build or application restart ran. The updated rendering has offline evidence. A browser review of the updated bundle and Spot symbol-specific commission were not observed. No Session Start, policy write to the running app, order or permission change occurred. [Operator guide](BINANCE_READ_ONLY_ACCOUNT.md)

### Account dashboard browser verification

Development base `547b74e` plus the dashboard expiry presentation change. The operator closed the account viewer. Port 5173 and the SQLite checkout guard were available before preparation. The first sandboxed command stopped in Windows user lookup before Vite. The canonical command then compiled exactly once and published `build-nKEkXd`. The separate `--verify` command passed the receipt and artifact checks. The served HTML, JavaScript and CSS each matched the verified files by SHA-256.

Headless Chromium followed all 11 sidebar links on `http://127.0.0.1:5173/` through one application shell. The real preview disabled account access and policy editing. Browser-only synthetic GET fixtures covered exact Spot dust, locked-only balances, Spot and Futures zero-row toggles, Futures asset precision, and expanded fee and BTCUSDT bracket tables. Missing and expired commission and brackets displayed **Unavailable**. The change suppresses expired tables while retaining the labelled stale balance snapshot. No real account data or screenshots were collected. The Chromium check observed zero page exceptions, off-origin requests or WebSocket connections. [Sanitized browser receipt](../tmp/account-dashboard-browser-verification/browser-receipt.json)

The preview's real session Start endpoint returned HTTP 409 with the read-only denial. Settings PUT returned HTTP 409 because the preview has no policy writer. The application remained STOPPED with no paper ledger, feed or order. Amount-specific validation against fresh same-product Binance availability and separation from simulated paper balances are covered by the earlier passing allocation regressions. Those checks were not repeated, and no actual allocation attempt against a fresh Binance balance was made in the preview. [Allocation evidence](#account-precision-and-commission-audit)

The read-only preview remains available on port 5173. No authenticated refresh, order, automation, permission change or repeat compilation occurred. The operator's cached Spot account-default fees and BTCUSDT Futures evidence remain historical. Spot symbol-specific commission was not observed.

### Fresh Binance commission and BTCUSDT Futures bracket verification

On 2026-12-23, Development base `547b74e` with existing local changes. The fixture preview closed cleanly and the account-only launcher reused `build-nKEkXd`. The operator supplied the existing HMAC credential through masked local prompts. One serial sequence used `node tmp/binance-fresh-commissions.mjs` to call the existing four loopback refreshes with the shared cooldown. Each refresh passed the permission check and returned local HTTP 200 with a fresh snapshot and correctly scoped Binance results. The exact upstream success status and venue-provided timestamps are outside the projection. The UTC times below are local account observation and expiry times. [Sanitized local receipt](../tmp/binance-fresh-commission-verification/receipt.json)

| Scope and Binance source | Observed UTC | Expired UTC | Maker / taker fractions |
| --- | --- | --- | --- |
| Spot account default, `/api/v3/account` | 10:33:22.674 | 10:34:22.674 | `0.001 / 0.001` |
| Spot BTCUSDT, `/api/v3/account/commission` | 10:33:39.242 | 10:34:39.242 | `0.001 / 0.001` |
| Spot ETHUSDT, `/api/v3/account/commission` | 10:33:55.995 | 10:34:55.995 | `0.001 / 0.001` |
| USDⓈ-M BTCUSDT, `/fapi/v1/commissionRate` and `/fapi/v1/leverageBracket` | 10:34:13.280 | 10:35:13.280 | `0.0002 / 0.0005` |

Spot buyer and seller fractions were zero. Both symbol responses also had zero special and tax components and a BNB standard-commission multiplier of `0.75`. Both discount flags were enabled. The received asset is the fee base and denomination when paying without BNB. The alternate BNB denomination depends on eligibility and sufficient BNB at execution. The default account response lacked symbol special, tax and discount metadata. [Binance Spot rate and discount contract](https://developers.binance.com/en/docs/catalog/core-trading-spot-trading/api/rest-api/account) · [Spot commission calculation](https://developers.binance.com/en/docs/products/spot/faqs/commission_faq)

USDⓈ-M rates are fractions of contract notional. BTCUSDT trades normally pay in USDT with a conditional BNB payment option. The account projection exposed maker and taker only. It did not establish BNB burn, effective fee-asset selection, RPI commission or settled fee charges. The same fresh Futures response verified 12 account-specific leverage tiers. Tier one had a 0 to 300,000 USDT notional range, 150× maximum initial leverage and a `0.004` maintenance ratio. The optional account notional coefficient was absent. These are exchange bracket values and confer no ArbiX leverage or execution authorization. [Binance Futures account endpoints](https://developers.binance.com/en/docs/catalog/core-trading-derivatives-trading-usd-s-m-futures/api/rest-api/account) · [Futures fee denominations](https://www.binance.com/en-IA/support/faq/detail/360033544231)

No public estimates populated these account rates. Settings still takes the server-owned fresh same-product availability and denies any changed amount above it before saving. Earlier focused regressions verified that boundary and paper balance separation. The account-only launch had no ledger or policy writer and no Settings mutation was attempted. No orders, transfers, withdrawals, automation, rebuild or test reruns occurred.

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
| PASS | The Development routes and adapter sources support the Binance terminal. The financial SQLite migrations and stale writer recovery were retained. Prior ledgers, receipts and the separate Production release were preserved. |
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
