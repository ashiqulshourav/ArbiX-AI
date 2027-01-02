# Current handoff

## 2027-01-02 | rc.24 experimental exit selection

Packaged and verified 0.1.0-rc.24 under tmp/rc12-consolidated-acceptance/standalone/releases, dashboard build-LLKLDY. From that release directory use `.\Start-Arbix.ps1 -ExperimentalPaper -RewardRisk 1.0 -ExitModel ATR`. Check Home for STOPPED, ATR and loss headroom before manual Start. See TRADING_SESSION_RUNBOOK.md for per-strategy overrides. Legacy cohorts and rc.23 remain intact.

Six reviewed contracts were copied to the new state/experimental-paper-1.0-aaaaa/futures-research.json only, with no entry plans. STRK/HOME/ICNT expire from 2027-01-03 10:01 UTC (4:01 PM Dhaka), BANK/INIT/XPL from 12:33 UTC (6:33 PM Dhaka). Refresh expired terms and revalidate applicability. Other mixes require their own terms. Live locked, Demo deferred. No operator session started. Next supervised acceptance must check actual market decisions, costs and settlements. Fixture results do not demonstrate profitability.


## 2027-01-02 | Controlled exit benchmark

Retain rc.23. The offline ATR alternative admitted nine additional candle cases, all STRK Futures. Only one setup qualified under both target policies and both lost identically. Separate depth evidence supported no cost-qualified setups. See [benchmark](TESTING_AND_ACCEPTANCE.md#2027-01-02--controlled-exit-benchmark). No promotion or session.

Development fixes align estimated exit fees to the adverse target notional used in net reward and emit masked-launcher terms receipts only after restoring the caller's working directory. Six reviewed contracts staged at tmp/rc23-reassessment/futures-research.json (not installed). STRK/HOME/ICNT expire from 2027-01-03 10:01:26 UTC. BANK/INIT/XPL expire from 12:33:18 UTC that day. Refresh expired terms before any later integration and recheck public cadence and applicable fees. Existing standalone state unchanged. Next require matching executable entry and exit books for independent candidate histories before changing TP policy.


## 2027-01-02 | Decision reassessment after rc.23

Retain rc.23. Development now reserves experimental Futures entry detail for contracts with current reviewed terms, keeps held instruments under observation and handles confirmed range and sweep reversals separately from trend alignment. Signal identifiers link the bounded technical, selection and admission evidence. Historical receipts remain unchanged. See [paired replay and limitations](TESTING_AND_ACCEPTANCE.md#decision-reassessment).

Both copied ledgers were flat by fill count. Only partial session telemetry survived. Two ENAUSDT 3m attempts failed actual cost or price checks. The paired archive yielded zero cost passes for both model families. Keep strict rules, loss budgets and live lock. No new session or package. Next compare the cost screen against executable size on longer independent archives containing synchronized depth, reviewed terms and funding. Do not substitute stale account terms, extrapolate fills or extend targets beyond barriers.

## rc.23 Experimental Paper 1.0 terms staging

The masked FuturesTermsOnly reader prints JSON lines without persisting them. The 1.0 ledger directory had no futures-research.json. Other saved bracket reviews expired by 2027-01-01 16:21:54 UTC. The current public funding observation was 4h for STRK, HOME and ICNT. Do not reuse the old ICNT 1h assumption. rc.23 reads the manifest once at launch. No active state was edited.

The operator supplied the three sanitized receipts. Tier-1 extracts and digest-pinned futures-research.json are staged under tmp/rc23-verification/terms-1798884086345. The actual packaged loader accepted all three in an isolated STOPPED database, verified 4h per symbol and rejected expired terms. Standard estimates remain the selected fee provenance and match the observed 0.0002/0.0005. Guarded funding ceiling 0.001, no approved plans or higher leverage reviews. The first review expires 2027-01-03 10:01:26 UTC. No active state modified because writer markers remain.

After safe shutdown run `node .\scripts\Stage-ArbixExperimentalTerms.mjs --install-staged` from Development before expiry. Only after verified readback use the 1.0 launcher below. The command refuses existing manifests and active locks. Installation and market eligibility remain unverified.

## 2027-01-02 | rc.23 Experimental Paper intervals

rc.22 already calculated range-edge rejection, sweep and directional pattern evidence. It selected only the 15m experimental frame. The optional 1m route selected Momentum Surge alone. This explains excluded timeframes, not the precise reason for every reported abstention. rc.23 independently scores closed 1m, UTC-aligned 3m from contiguous minutes, 5m and 15m. Short momentum uses the matching high-volume continuation window with live book revalidation. Higher context, structural targets, cost and portfolio gates remain mandatory. Signals and invalidation are scoped by instrument, strategy and interval. Strict entry selection is unchanged.

Only after safe closure of the prior launcher, run the following from Development, matching the prior ratio. Keep the same state directory and all receipts. A short-frame open position requires rc.23 for recovery. Do not downgrade with exposure.

~~~powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\tmp\rc12-consolidated-acceptance\standalone\releases\0.1.0-rc.23\Start-Arbix.ps1 -ExperimentalPaper -RewardRisk 1.0
~~~

The public /fapi/v1/fundingInfo GET reported 4h for STRKUSDT, HOMEUSDT and ICNTUSDT. No fresh authenticated terms received. The read-only -FuturesTermsOnly workflow needs local masked input. Keep Futures parked until scoped brackets and fees are verified, the guarded funding limit reviewed and the correct cohort manifest staged with the engine closed. Live locked. Futures Demo deferred.

## 2027-01-02 | rc.22 Experimental Paper Trading

Offline functional verification only. Five competing 15m variants share the guarded scanner, book revalidation and executors in each isolated cohort. The strategy IDs map breakout to breakout, mean-reversion to confirmed range boundary, smc to liquidity sweep, momentum to high-volume continuation and trend-following to top-down SMC or pattern evidence. One eligible setup per instrument competes on stressed economics. This is not a paired backtest. Strict and shadow thresholds remain unchanged. No automatic promotion or market Start. Futures Demo deferred and live locked.

Use a separate PowerShell with the previous engine safely closed and port 5173 free. Select exactly one R:R floor per launch (0.75, 1.0 or 1.25, default 1.25). The command below selects 1.0.

~~~powershell
Set-Location -LiteralPath 'D:\Dream\arbix-ai-starter\arbix-ai\tmp\rc12-consolidated-acceptance\standalone\releases\0.1.0-rc.22'
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\Start-Arbix.ps1 -ExperimentalPaper -RewardRisk 1.0
~~~

Open http://127.0.0.1:5173/ and check STOPPED, Experimental Paper Trading and the chosen ratio. Choose duration and entry limits and manually select **Start Research Session**. Use Home for cohort risk and sessions, Positions for current exposure and the Trading Decision Timeline for receipts and directional strategy settlements. Stop safely and reconcile before switching profiles. Do not switch cohorts to avoid a lock or leave a position unmanaged.

Each ratio persists its own receipt, Spot and Futures ledgers under state/experimental-paper-<ratio>. Never mix their files. Use the same flags plus -Backup while stopped. The launcher supplies standard fee estimates and all three 5% limits when no configuration exists. Optional state/config/experimental-paper-<ratio>.json uses cohort keys with each percentage set to the string "5". Put fresh reviewed futures-research.json inside the chosen ledger directory. Missing terms park Futures. Higher leverage reviews require independent evidence for this variant and direction and an ID starting with experimental-<ratio>-. No credentials or approvals are inherited.

Dashboard build-CxhAmg and isolated restart and backup verified. See TESTING_AND_ACCEPTANCE.md. No experimental market outcomes yet.

## 2027-01-02 · Shadow-only shortlist

The early structural room shortlist now only reports a shadow timeline observation. It cannot skip strategies, reorder markets or invalidate signals. Existing post-plan gates remain in force. [Offline chart comparison](TESTING_AND_ACCEPTANCE.md#offline-chart-comparison) found no evidence to prefer breakout v2. No new collection, packaging or promotion.

## Structural room first

Development only. Structural room now precedes pattern and strategy work for flat experimental instruments. The paired forward replay would have evaluated 5 of 140 books, with no qualifying plans or hypothetical fills in either arm. One tape was interrupted and the final window stopped on sustained host CPU. Do not restart automatically. Keep unpackaged pending independent positive controls and enough closures to measure opportunity retention.

## Profit room screen

Development only. MarketActivity now ranks both directions by multi-window displacement and estimated trading friction. The guarded structural scanner checks fresh two-sided depth and stressed structural reward before shortlisting, reports separate BUY/LONG/SHORT ranks and caches top-down pattern evidence. Pattern context remains research-only. No release or trading session. See [focused evidence](TESTING_AND_ACCEPTANCE.md#profit-room-screen). Next capture synchronized market-wide rankings, closed bars and executable books on independent dates. Neither policy produced fills in the reused windows.

## 2027-01-02 · Development pattern shadow v2, unpackaged

Closed-bar validity now follows UTC boundaries in shadow only. The prior 198 populated 5m misses arose from applying a 30-second snapshot lifetime to a five-minute cache. No rc.21 tape reread. Confirmed retests, pullbacks and structural target selection remain experimental. The later 593 archived books yielded 126 → 212 side observations, 58 → 49 distinct setups, 68 → 32 independent attempts and zero fills in either model. Expectancy and trade drawdown remain unknown. See [acceptance](TESTING_AND_ACCEPTANCE.md#shadow-v2-replay). Next obtain independent depth through multiple confirmations and exits, particularly 3m triggers, before promotion. No packaging, session launch or financial state changes. Live stays locked.

## Standalone rc.21 pattern shadow

Verified standalone `0.1.0-rc.21` with dashboard `build-2q0TZW`, 1,456 manifest files, native SQLite and live locked. The exclusive public research mode uses the existing Strategies page, one optional symbol per product, separate Spot BUY and Futures LONG/SHORT comparisons and bounded replay tapes in `state/pattern-shadow-research`. The packaged STOPPED fixture rejected paper Start and made zero network attempts. The active release, ledgers, backups and recovery state were left in place. Futures Demo remains deferred.

After the prior launcher finishes its monitoring obligations and closes cleanly, use a separate PowerShell window with port 5173 free.

```powershell
Set-Location -LiteralPath 'D:\Dream\arbix-ai-starter\arbix-ai\tmp\rc12-consolidated-acceptance\standalone\releases\0.1.0-rc.21'
.\Start-Arbix.ps1 -Verify
.\Start-Arbix.ps1 -PatternShadowResearch
```

Open [Strategies](http://127.0.0.1:5173/strategies), confirm STOPPED, choose eligible symbols and duration, then manually select **Start Pattern Shadow**. Capture independent dates and check closed daily and 4H coverage, distinct books, costs and closed sample sizes. **Stop Pattern Shadow** ends collection. Preserve the UUID tapes for separate review.

Nine focused Engine cases, one dashboard case and both typechecks passed. The 12 historical plans represented five symbol/time/direction observations. Six failed the stressed entry floor, four failed net reward-to-risk and two exceeded fee-inclusive simulated funding. A same-side confirmation requirement retained 0/21 technical signals. The neutral-allowed comparison retained 21/21 before financial checks. All variants had zero closes, so expectancy is unavailable. Public forward capture and performance validation remain pending. [Acceptance](TESTING_AND_ACCEPTANCE.md#standalone-rc21-pattern-shadow) · [Operating limits](RESEARCH_WORKSPACE.md#pattern-shadow-research)

## Consolidated pattern research

Development includes a timestamp-aligned 1D to 1m analysis pipeline, objective chart and candle detectors, and four directional SMC lifecycle models. A default-off `patternResearch` workspace option records diagnostic evidence in experimental guarded research using existing caches. All seven strategy and execution decisions retain their existing rules. The feature audit, rule definitions and validation limits are in the [pattern research guide](PATTERN_RESEARCH.md).

Twenty-five focused cases and the Engine typecheck passed. Four diagnostic holdout windows gave 21 Futures entry conditions at 15m, 12 structural plans and zero simulated fills. The fast rule had zero entry conditions, and the pattern filter had no qualifying additional execution evidence. No expectancy or promotion decision can be supported. Next, acquire independently dated depth tapes with sufficient daily and 4H startup history, verify event frequency and enough after-cost fills, then seek separate approval for forward research. The standalone release and existing state were left in place. [Acceptance](TESTING_AND_ACCEPTANCE.md#consolidated-pattern-research)

## Standalone rc.20 scanner evidence

Published and verified `0.1.0-rc.20` with dashboard `build-nfZJii`. It includes all five scanner follow-up fixes. Seventeen focused tests, both typechecks, all 11 Chromium routes and a paired rc.19 backup, rc.20 upgrade and rc.19 rollback rehearsal passed. Both versions opened restored copies in STOPPED and closed cleanly with zero exchange attempts. The confirmed live lock and the existing 200 USDT combined cap apply.

The verified rc.19 rollback backup is `state/backups/backup-cohort-guarded-research-20270101042022104-N21E8X`. Spot retained its 100 USDT allocation, 99.87028924 USDT cash, two historical fill receipts and −0.12971076 USDT realized P&L. Futures retained its 100 USDT wallet. Ledger schema versions remained Spot 6 and Futures 3. All eight checked original ledger, configuration and recovery files kept their hashes. The package did not open the working ledgers. [Package receipt](../tmp/rc20-verification/published-release.json) · [Restore evidence](../tmp/rc20-verification/restoration.json) · [Chromium receipt](../tmp/rc20-verification/browser-and-launch.json)

With port 5173 free, use the verified release and the existing external cohort:

```powershell
Set-Location -LiteralPath 'D:\Dream\arbix-ai-starter\arbix-ai\tmp\rc12-consolidated-acceptance\standalone\releases\0.1.0-rc.20'
.\Start-Arbix.ps1 -Verify
.\Start-Arbix.ps1 -CohortGuardedResearch -FastEntryResearch
```

Open `http://127.0.0.1:5173/` and confirm STOPPED. Fresh reviewed contract terms are still required before any Futures entry. For rollback, close rc.20 and retain its complete state before restoring the pre-upgrade backup to the original profile path. Use rc.19 with the same launcher flags after verifying that release. No market session was started for this package. [Release runbook](PRODUCTION_RELEASE_RUNBOOK.md#rc20-scanner-evidence) · [Acceptance](TESTING_AND_ACCEPTANCE.md#standalone-rc20-scanner-evidence)

## rc.19 scanner follow-up in Development

Guarded continuous research now records pre-admission outcomes separately from general observations. Spot SELL is tagged inventory-only. Eligible entries record executor selection, expiry, replacement or invalidation as observed. A bounded revisit can use one existing detail slot every three turns, with open-position priority retained. An expired setup may be recalculated with fresh evidence inside its confirmed band. Price invalidation still requires a newer closed candle. Momentum Surge reports missing closed minutes separately from missing post-close depth, and ranked candidates prioritize minute warmup in the existing request budget. Detailed selections carry the available signed move, rank, horizon and selection reason. Home and strategy rows put fresh evidence first and hide expired levels.

Focused serial checks passed for the scanner, persistence and dashboard. The running rc.19 release and ledgers were left in place. The changes are Development-only. [Verification](TESTING_AND_ACCEPTANCE.md#rc19-scanner-follow-up)

## Standalone rc.19 fast-entry research

Published `0.1.0-rc.19` with verified dashboard `build-A23Va6`. Both packaged cohort paths opened the same isolated fixture in STOPPED with the 100/100 USDT allocations, 200 USDT ceiling and live locked. The explicit flag activated fast research. The ordinary launch retained the default-off setting and ignored an inherited enable flag. No listener or external market request was opened by the verification. The active release and operator ledgers were left in place. [Package receipt](../tmp/rc19-replay/published-release.json)

Seven capital-screened, depth-backed windows included high-turnover STRKUSDT gains and losses, separate HOMEUSDT Futures evidence and XRPUSDT Spot. Fast had zero entry signals in 490 observations. The 15m baseline had 27 Futures technical conditions, 12 structural plans and zero entries. Both samples lack net expectancy. Closed impulse and wick confirmation dominate fast rejections. Structural room, fresh executable prices and after-cost reward filter the baseline. Keep the strategy experimental and retain all safeguards. [Acceptance evidence](TESTING_AND_ACCEPTANCE.md#rc19-capital-screened-fast-entry-replay)

After rc.18 reaches a safe shutdown and releases its writers, verify, back up and open the existing cohort:

```powershell
Set-Location -LiteralPath 'D:\Dream\arbix-ai-starter\arbix-ai\tmp\rc12-consolidated-acceptance\standalone\releases\0.1.0-rc.19'
.\Start-Arbix.ps1 -Verify
.\Start-Arbix.ps1 -CohortGuardedResearch -Backup
.\Start-Arbix.ps1 -CohortGuardedResearch -FastEntryResearch
```

Open `http://127.0.0.1:5173/` and verify STOPPED and reconciliation. Fresh terms gate Futures. Decide separately when to use Start Research Session. Keep `rc.18` and the verified backup for rollback.

## Fast-entry execution pricing audit

The default-off 1m Development policy separates the signal quote from the tick-rounded IOC cap. It budgets the existing 3 bps once, sizes and tests structural reward at the cap, and rechecks stressed executable VWAP before submission. Spot and Futures retain their own fees, funding and risk gates. The prior 324-minute Spot comparison now fails three setups on negative fee-adjusted target reward and a fourth on structure. No fast fill occurred. The unchanged comparator's replay pricing still limits the interpretation of its results.

Independent SOLUSDT Futures archive evidence gave 16 LONG and 22 SHORT structural observations for the 15m baseline and zero for fast 1m. The historical lot required at least 172.55 USDT at 1× across the sample, above guarded funding. Neither side produced expectancy evidence. Keep the variant default-off. For the next comparison, freeze chronological windows for contracts whose verified historical lots fit guarded capital and collect executable depth for entry and exit. rc.18 was left running and no package was prepared. [Evidence](TESTING_AND_ACCEPTANCE.md#fast-entry-execution-pricing-audit)

## Fast-volume entry research

rc.18 continuous admissions require a 15m primary frame. Its 1m and 5m evidence can inform activity, structure and the existing Surge strategy, and derived 3m evidence can inform ranking and targets. None provides an independent entry clock. A later 1,024-record timeline slice contained 576 technical abstentions and 72 entry-drift abstentions on 15m. Mean Reversion, Breakout and Momentum accounted for 122, 113 and 103 technical abstentions respectively. The 19 retained conditionals were Spot inventory exits. No admission was recorded in that session at capture. [Retained telemetry](../tmp/fast-volume-research/retained-rc18.json)

Development adds an opt-in `fastVolumeResearch: true` in the research workspace JSON for continuous experimental paper only. The separately tagged fast variant uses closed 1m execution evidence with rolling 1m, 3m and 5m impulses, a prior ATR and spread floor, existing relative volume and executable book checks, and structural targets and stops. Its entry and holding confirmation use the minute frame. The six existing families and the original Momentum Surge rule remain available. No active configuration was changed.

Six frozen Spot holdouts supplied 324 minutes. Classical 1m baselines closed one Breakout trade at −0.025795768596 USDT after modeled costs. The structural comparator and fast variant closed zero. The fast variant produced four independent BUY intents, each denied by the same 3 bps price-limit stress. Futures SHORT passed deterministic admission and revalidation fixtures. Chronological paired-depth Futures evidence and meaningful after-cost expectancy are pending. Keep the fast option off by default. No release was prepared. [Evidence](TESTING_AND_ACCEPTANCE.md#fast-volume-timeframe-research)
## Standalone rc.18 overnight reconciliation

The rc.17 cohort recorded one WLDUSDT Mean Reversion v1 entry at 12:05:32 AM Bangladesh time on January 1, 2027. It bought 53 WLD at 0.2262 USDT. The hard stop sold 52.9 WLD at 0.2244 at 01:00:02 AM. Net was −0.12971076 USDT, including the two fees and 0.047 WLD sub-lot residue at zero realizable value. Spot reconciled flat at 99.87028924 USDT and Futures flat at 100 USDT with zero Futures receipts. The last retained record is 02:02:29 AM Bangladesh time. Spot control was still armed and no clean shutdown receipt was found. Both SQLite evidence copies passed integrity checks. Combined loss headroom on the flat books was 9.79226794 USDT with no cohort loss lock. [Reconciliation](../tmp/rc18-verification/overnight/reconciliation.json)

The final deduplicated retention window contains 498 Spot and 357 Futures strategy abstentions. Technical predicates account for 411 and 259 respectively. The nine retained conditionals were Spot inventory exits. There were no execution rejections in the full session admission journal. The confirmed Futures parking defect separately removed execution coverage. Entry drift rejected 3 Spot and 14 Futures observations. The buffered target at or behind entry rejected 1 Spot and 15 Futures observations. Fee-adjusted reward rejected 4 Spot and 11 Futures observations. These gates can eliminate otherwise technically valid high-activity candidates. This live slice establishes scarcity and does not establish better outcomes under looser rules.

rc.18 ships the guarded Futures activation fix and reuses dashboard `build-1Rj0Ra`. Focused checks passed for product-separated gainer/loser ranking, independent guarded LONG and SHORT entries, warmup and retry, and Spot-only quarantine. The packaged verifier checked 1,449 files and native SQLite. A stopped isolated smoke and a packaged reopen of the copied overnight ledgers passed. The original database and WAL hashes matched. The existing rc.17 state and the earlier expanded profile remain available. [Publication](../tmp/rc18-verification/published-release.json) · [Acceptance](TESTING_AND_ACCEPTANCE.md#rc18-overnight-and-guarded-futures-acceptance)

The two cohort writer markers refer to absent PID 21248 on the original host. Port 5173 was free when checked. Use the same host and the guarded recovery launcher, which checks exclusive access before clearing stale markers. The historical Spot latch must be reviewed after launch. It is separate from the cohort loss locks.

```powershell
Set-Location -LiteralPath 'D:\Dream\arbix-ai-starter\arbix-ai\tmp\rc12-consolidated-acceptance\standalone\releases\0.1.0-rc.18'
.\Start-Arbix.ps1 -Verify
.\Start-Arbix.ps1 -CohortGuardedResearch -RecoverWriterLocks
.\Start-Arbix.ps1 -CohortGuardedResearch -Backup
.\Start-Arbix.ps1 -CohortGuardedResearch
```

Open `http://127.0.0.1:5173/` and reconcile the flat balances and recorded loss before authorizing any recovery reset or manual Start. Reviewed terms still expire independently. Live stays locked and Futures Demo remains deferred.

## rc.17 running-session admission audit

The December 31 18:04:52 UTC snapshot showed clear cohort risk and zero entries. The subsequent read-only timeline copy retained 379 Spot and 462 Futures strategy abstentions. There were 27 Spot SELL conditionals and one Spot BUY in that deduplicated slice, and zero Futures conditionals. Neither product recorded an execution rejection. Spot established its first guarded entry when WLDUSDT BUY passed at 18:05:32 UTC. A Spot SELL signal requires existing inventory. Keep cumulative scanner counts separate from the bounded timeline and admission journal.

Futures was stopped and unlatched while its runtime reported `canStart`. STRKUSDT and HOMEUSDT passed the current public capital screen with active reviewed terms. ICNTUSDT lacked the required sampled liquidity. rc.17 selects its active products at Start and does not retry a parked product when evidence improves. The particular unavailable input at the original Start was not retained. The Futures page also required an observation or chart symbol to show its capital screen.

Development now rechecks parked Futures during an operator-started guarded session with bounded backoff. It keeps Futures outside entry scope until synchronized and revalidated, leaves Spot available during warmup and keeps Spot-only residual recovery scoped to Spot. The Futures page can show capital evidence for an eligible reviewed contract without a chart selection. Four focused session cases and the Market Engine typecheck passed. The running rc.17 was left in place. No build, package or market restart. [Evidence](TESTING_AND_ACCEPTANCE.md#rc17-parked-futures-and-spot-admission)

## Standalone rc.17 isolated paper cohort

Published `0.1.0-rc.17` with dashboard `build-1Rj0Ra`. The separate cohort starts with 100 USDT per product, a 200 USDT combined exposure cap and fixed 5% starting-capital budgets of 5 USDT per product and 10 USDT combined. Current equity drawdown from durable high-water marks and forward downside consume headroom. Breached limits are latched to their scope through restarts. Product-specific blocks leave a healthy peer eligible when shared risk permits. The shared cap is ten open positions and the minimum cooldown is five seconds. Spot and Futures retain 0.30 and 0.50 USDT per-trade stressed-loss caps, respectively. Futures can use 1×, 2×, 3× or 5× only through the existing review gates.

For new Futures positions, paid fees, funding and current mark losses are reflected in equity. The open risk reserve estimates the additional move to a stressed executable exit, the incremental exit fee and prospective funding. Missing executable depth blocks entries until risk is available. Pre-submit checks include the expected mark-down and post-fill reserve. Legacy Futures positions lacking persisted forward inputs retain their earlier conservative reserve. Home shows cohort equity P&L, drawdown, reserves, headroom and exact current blocks alongside the latest recorded admissions.

The rc.16 listener remained on port 5173. Its expanded profile retains the original loss budget, historical losses and PUMP recovery obligation. Keep monitoring there while the residual requires active supervision. The new release and external cohort configuration are staged separately. The new ledgers are created only on the first stopped launch. The copied STRKUSDT, HOMEUSDT and ICNTUSDT Futures terms retain their original evidence timestamps and expire individually around 16:21 UTC on January 1, 2027. Expired or otherwise insufficient evidence parks Futures. [Runbook](PRODUCTION_RELEASE_RUNBOOK.md#rc17-isolated-paper-risk-cohort)

After rc.16 can close safely and the canonical port is free:

```powershell
Set-Location -LiteralPath 'D:\Dream\arbix-ai-starter\arbix-ai\tmp\rc12-consolidated-acceptance\standalone\releases\0.1.0-rc.17'
.\Start-Arbix.ps1 -Verify
.\Start-Arbix.ps1 -CohortGuardedResearch
```

Open `http://127.0.0.1:5173/`, confirm **STOPPED**, both 100 USDT wallets and the three loss budgets before considering **Start Research Session**. Package verification passed 1,449 files and native SQLite. The isolated stopped and restart receipts and paired backup passed. No market session ran. Supervised cohort performance, Futures Demo and live activation remain open. [Publication receipt](../tmp/rc17-verification/published-release.json) · [Acceptance](TESTING_AND_ACCEPTANCE.md#rc17-isolated-paper-cohort-risk)

## Active product boundary

ArbiX-AI supports Binance Spot and USDⓈ-M Futures exclusively. Run one launcher on `127.0.0.1:5173` with explicitly selected paper profiles, separate ledgers and manual Start. The ordinary paper ceiling is USD 50. Standalone rc.13 offers an explicitly isolated 200 USDT expanded guarded simulation alongside the ordinary profiles. Live execution is build-locked. Current supervised execution, strategy evidence and Production acceptance remain open. [Current roadmap](DEVELOPMENT_ROADMAP.md#binance-product-roadmap) · [Session runbook](TRADING_SESSION_RUNBOOK.md) · [Historical archive](archive/README.md)

## Standalone rc.16 paper residual quarantine

rc.16 packages the Spot partial-IOC entry and partial-exit safeguards with explicit guarded-paper residual quarantine. The approval replays the Spot account and position ledger, checks every retained fill against its depth receipt, venue filters and fees, and verifies a fresh below-minimum quote for each pending residual. A failed reconciliation, active or latched Futures account, stale market, full position cap or portfolio loss denial keeps entries blocked. Successful approval re-arms only the authorized Spot session, records the exact residuals and retains their positions and protective exits. Futures stays stopped. This paper policy has no Production order or recovery path.

Each retained quantity, cost basis, fee, mark and P&L remains on the existing ledger. The residual still counts as an open position and against exposure. The preflight and per-entry risk calculations reserve its full marked value as possible further downside, with the existing per-position minimum reserve. If PUMP still has the previously observed valuation around 4.77 USDT, that reserve alone exceeds the unchanged 2 USDT portfolio loss budget. Use ordinary monitoring or analysis-only in that case. Only fresh executable depth can fill the retained exit. There is no rescue order or write-off. Restart requires reconciliation and new authorization.

Published `0.1.0-rc.16` with dashboard `build-4Qzme4`. `-Verify` passed 1,448 files and native SQLite. Manifest SHA-256 `2eec6f57e8f3f9ba62a1aebcfba4eacb052490f26eba31d2fcf845d5c8b32e3`. An isolated packaged API fixture served all 11 routes, required explicit authorization, preserved fills and retained inventory, and restored recovery after Stop with zero external requests. rc.15 remained listening. Shared ledgers and configuration were not opened or modified by rc.16 verification. [Package](../tmp/rc16-verification/published-release.json) · [Fixture](../tmp/rc16-verification/packaged-quarantine.json) · [Acceptance](TESTING_AND_ACCEPTANCE.md#standalone-rc16-paper-residual-quarantine)

After rc.15 closes and releases its writers, use the same external guarded paper state:

```powershell
Set-Location -LiteralPath 'D:\Dream\arbix-ai-starter\arbix-ai\tmp\rc12-consolidated-acceptance\standalone\releases\0.1.0-rc.16'
.\Start-Arbix.ps1 -Verify
.\Start-Arbix.ps1 -ExpandedGuardedResearch
```

Open `http://127.0.0.1:5173/` and select **Reconnect & Resume Monitoring** if recovery is required. **Quarantine Residual & Start Spot Paper** is a separate manual approval and may be refused by current evidence or risk. Backup and rollback continue to use the paired state and existing release tools. [Operator procedure](PRODUCTION_RELEASE_RUNBOOK.md#rc16-guarded-spot-residual-quarantine)

## Partial IOC entry and residual analysis

Development checks the actual simulated IOC buy quantity after base fees and sell-lot rounding before booking a fill. A depth-limited entry keeps the existing exit economics and must also clear the market filters and cover the inventory at an additional 20 bps of minimum-notional stress. Adaptive resizing cannot bypass that check. The archived PUMP entry had 5.005415 USDT of legal lot notional at 20 bps. The extra allowance takes the same lot to 4.994751 USDT, so Development rejects it before recording a buy. A market gap can still create a below-minimum position from a legal fill.

On the updated Development dashboard, reopen a retained position with **Reconnect & Resume Monitoring**. **Review Residual & Continue Analysis** requires confirmation, a Spot-only recovery scope, a durable pending exit and a current synchronized book and venue rules that prove the sellable lot is below the minimum. Review records the order rules, quote, quantity, exposure, fees, basis and P&L in the paper timeline. The existing bounded scanner can then collect analytical evidence while protective monitoring continues. New paper entries stay blocked and all open-position and risk accounting remains in force. **Stop Residual Analysis** stops screening and leaves protection running. Only an actual legal paper sell can close the position. No rescue buy, inventory write-off, reset or accounting adjustment is part of the workflow. rc.15 remains unchanged. [Verification](TESTING_AND_ACCEPTANCE.md#partial-ioc-entry-and-residual-analysis)

## rc.15 PUMPUSDT minimum-notional recovery

PUMPUSDT `spot-20` is in **EXIT PENDING** with a durable hard stop-loss request. Its sole fill was a 1,335 PUMP partial IOC buy at 0.003824 USDT less 1.335 PUMP base fee. PUMP `spot-15` was a separate completed trade. Current Binance rules require a 1 PUMP lot step and 5 USDT market minimum. The 1,333 PUMP legal lot was worth 4.765475 USDT at the sampled bid with ample depth. The packaged quote replay returned `minNotional`. The original stop with 20 bps stress left 5.005415 USDT of executable notional, which the later price gap took below the minimum. [Position and rules](../tmp/rc15-pump-exit-review/position20-receipt.json) · [Quote replay](../tmp/rc15-pump-exit-review/quote-rejection.json)

Keep rc.15 in **MONITORING** with the original hard-stop request and recovery latch. Once fresh executable depth and current filters allow the full 1,333 PUMP sell for at least 5 USDT, the existing paper engine can settle it. The first single-price bid tick is 0.003751 USDT. After a recorded sell, the existing guarded accounting can record 0.665 PUMP as zero-realizable sub-lot residue. Verify the receipt, fees, realized loss and closed position before any subsequent reset. Keep the position unresolved if the market supplies no legal exit. The last read-only observation still showed no sell and entries blocked. [Monitoring evidence](../tmp/rc15-pump-exit-review/current-monitoring.json)

Development sizes profit and depth-limited protective reductions to leave a legal/reconcilable remainder at the stressed price. It defers infeasible splits and displays the exact rejected exit rule on open rows. Full legal exits still use existing executable depth. Nine focused cases and the Market Engine typecheck passed. The running rc.15 process and ledger remained in place. No build or deployment ran. [Verification](TESTING_AND_ACCEPTANCE.md#rc15-pumpusdt-pending-exit-and-partial-sizing)

## Standalone rc.15 guarded paper and lock recovery

Recovered the rc.14 expanded Spot and Futures writer markers belonging to absent PID 9276 on `ashiqulshourav`. Deny-write handles covered both databases and their WAL and SHM files while the recovery command ran. The six original file hashes matched after recovery. Read-only integrity on the evidence copies passed. Spot retained ENAUSDT, TAOUSDT and PUMPUSDT with their original protection, 69.70718766 USDT cash and −1.19092534 USDT cumulative realized P&L. The interrupted Spot control remains armed on disk for restart recovery. Futures was flat with a 100 USDT wallet. No latch was reset and no fill or balance was edited. [Reconciliation](../tmp/rc14-writer-evidence-20261231-162842/reconciliation.json)

rc.15 packages high-activity discovery, causal 1m/3m/5m/15m and higher context, structural TP, independent entry reconfirmation, advanced position management, persistent reconnect, Pause New Entries and Dhaka local time. The combined ten-position limit, 100 USDT allocations, 200 USDT exposure ceiling and existing 1×–5× review gates remain in force. The packaged `-RecoverWriterLocks` is a separate maintenance command and rejects active or ambiguous locks before removing markers. Release verification passed 1,448 files and native SQLite. Dashboard `build-9tIbX6`. Manifest SHA-256 `b38ea585b8289fd634518229f642fd3901cc107302b47c7a02887dc9a9b05cd1`. [Acceptance](TESTING_AND_ACCEPTANCE.md#standalone-rc15-guarded-paper-and-recovery) · [Runbook](PRODUCTION_RELEASE_RUNBOOK.md#rc15-expanded-guarded-paper-and-writer-recovery)

Refreshed unsigned rules, funding cadence, executable depth, mark and open interest for STRKUSDT, HOMEUSDT and ICNTUSDT. The December 31 16:21 UTC operator-provided authenticated brackets remain valid for 24 hours from each original timestamp. The external profile now has their reviewed manifest with an explicit Binance standard paper-fee estimate. All six 1× sizing diagnostics passed. The current market and strategy gate still applies at admission. Futures Demo stays deferred and live stays locked. [Public preflight](../tmp/rc15-futures-public/futures-directional-check.json)

From PowerShell, launch only when ready to supervise:

```powershell
Set-Location -LiteralPath 'D:\Dream\arbix-ai-starter\arbix-ai\tmp\rc12-consolidated-acceptance\standalone\releases\0.1.0-rc.15'
.\Start-Arbix.ps1 -Verify
.\Start-Arbix.ps1 -ExpandedGuardedResearch
```

Open `http://127.0.0.1:5173/`. Expect **RECOVERY REQUIRED** with the three retained Spot positions. Select **Reconnect & Resume Monitoring** to keep managing their saved SL/TP. Review their reconciliation and the refreshed Futures gates before any manual Start. Use `-ExpandedGuardedResearch -RecoverWriterLocks` only after a confirmed stale lock on the original host. Preserve rc.14 and the paired backup for rollback. The smoke session used copies and exited with code 1 because the three positions were retained. It released the listener and both writers. No market session was started.

## Independent entry reconfirmation and Futures review

Development `structure-activity-v2` invalidates a moved or directionally rejected entry and hides its stale levels. A separate, newer closed-candle confirmation can generate a new setup at current executable prices under the original entry limit and capital checks. Target search now uses closed 1m, derived 3m, 5m, 15m and available higher-timeframe swings, trendlines, active SMC zones and previous-day levels. The nearest obstacle, four-ATR envelope, fee-inclusive reward-to-risk and all existing loss limits still apply. The seven strategy rules and position management retain their existing behavior.

An independent matched holdout of 108 ETHUSDT and ADAUSDT minute pairs had three baseline intents, one v1 intent and three v2 intents. All failed after the existing 3 bps execution stress and there were no fills. Eight 15m checkpoints had zero conditional buys across the variants. More executable 15m evidence is needed before judging performance or reconsidering the price model.

STRKUSDT, HOMEUSDT and ICNTUSDT now have operator-provided December 31 read-only Binance bracket and commission evidence. Scoped public depth confirmed 1× minimum-size LONG and SHORT diagnostics for all three, with 5.002592–5.238 USDT initial margin and 0.1455917148–0.167475195 USDT stressed loss. The reviewed terms file passed the actual loader in a stopped, isolated 100/100 USDT fixture. It expires per symbol after 24 hours. A future Development trial must revalidate live public prices, rules, funding, strategy and total portfolio risk. Elevated leverage still needs its existing strategy-, contract- and side-scoped review. Use the staged manifest in a separate Development cohort, after explicit approval and when the canonical port is free. rc.14 was left alone. No package or session Start. [Manifest](../tmp/activity-entry-followup/futures-research.json) · [Acceptance](TESTING_AND_ACCEPTANCE.md#independent-entry-reconfirmation-and-futures-screen)

## Structural replay gate follow-up and rc.14 PUMP settlement

The frozen 1m replay had later paired books for all 702 held-out bars. Structural planning rejected 64 of 135 baseline Spot buys. Fifty-six had no confirmed level ahead of entry, six had a buffered target at or behind entry, and two had an invalid protective stop. The four-ATR distance limit never bound. Of the 71 revised entry intents, 68 exceeded the original limit after 3 bps of modeled execution stress and three exceeded the limit at the raw best quote. No revised intent reached the fee-adjusted reward-to-risk check. Five new independent depth-backed windows yielded 270 held-out minutes. Their baseline closed one trade for −0.04365438 USDT after costs and the revised policy had zero fills. Twenty 15m checkpoints provide signal evidence. The separate August 2024 candle sample adds 25 high-volatility 15m observations without simulated fills. [Detailed evidence and receipts](TESTING_AND_ACCEPTANCE.md#structural-replay-gates-independent-coverage-and-pump-settlement)

rc.14 PUMPUSDT position 15 completed a 1,649-unit partial take-profit at 0.003668, tightened its stop to fee-aware breakeven at 0.003651 and sold the remaining 1,650-unit legal lot at 0.003699. Settlement was **+0.13993111 USDT**. No trailing change occurred. The running session and its ledgers were left alone.

Prioritize the Futures reviewed manifest before a combined operator trial. The known XAUTUSDT terms are dated December 23, 2026 and expired under the 24-hour review limit. The running expanded state has no local Futures manifest. Bring fresh scoped bracket, margin and funding cadence evidence through the existing authorized read-only workflow, select the applicable fee source, and stage the reviewed terms separately in Development. Use NORMAL 1× initially. The existing LONG/SHORT, liquidation, fee and leverage gates remain authoritative. Futures Demo stays deferred. No package was prepared. [Paper manifest](FUTURES_PAPER_RUNBOOK.md#configuration)

## High-activity discovery and structural guarded entries

Development implements `structure-activity-v1` for continuous experimental paper research. Discovery ranks gainers and losers from the existing per-product bulk ticker batches at 1m, 3m, 5m and 15m. Detailed ranking incorporates contiguous closed-minute relative volume, conservative turnover, volatility and executable liquidity. Open positions keep their priority. The scanner still uses the existing subscription and detail budgets.

The seven strategy families share the new ranking. New experimental entries need a volatility-buffered objective level, at least 0.01 USDT modeled net and a 1.25 fee-adjusted reward-to-stressed-risk ratio. The quote, direction, confirmation, structural target and price band are checked again before simulated submission. Momentum Surge now covers directional continuation, defended pullbacks and rejection setups on the four windows. Spot downside stays inventory-only. Reviewed Futures paper can open LONG or SHORT independently under the existing margin, funding, liquidation and 1×–5× review gates. Accept matching terms through the existing Development Futures manifest. Futures without current reviewed terms stays parked.

Twelve focused serial checks and all three affected typechecks passed. The matched replay used 702 low-volatility Spot minutes across 13 frozen windows. Baseline Breakout closed three trades for −0.052967131232 USDT after costs. The revised variant had zero fills, so its expectancy remains unavailable. No bundle or release was built. Review the independent replay and fixture results before approving a package. Validate separately with 15m, multi-timeframe, high-activity and reviewed Futures evidence. The 100 USDT allocations, 200 USDT exposure cap and combined ten-position maximum still apply. [Verification and comparison](TESTING_AND_ACCEPTANCE.md#high-activity-discovery-and-structural-guarded-entries) · [Reviewed Futures manifest](TRADING_SESSION_RUNBOOK.md#continuous-guarded-paper-research)

## rc.14 supervised paper performance checkpoint

The read-only December 31 sample had five Spot entries, two open longs (PUMPUSDT Momentum and ENAUSDT SMC), and three settlements totaling **−0.43119450 USDT**. TAOUSDT Breakout and STRKUSDT Volatility hit hard stops. TAOUSDT Momentum exited on a confirmed negative five-bar return above SL. All six fills used recorded full-size executable WebSocket quotes. No partial take-profit, breakeven or trailing change was recorded in the five audited positions. TAOUSDT's watchlist SELL shows the exit action of a Spot long. The original files, session and positions were left alone.

Thirteen archived Spot windows now include a fixed Momentum Surge replay with zero closes, alongside the six prior strategy results. These 1m samples do not validate the runtime's 15m setups. Next predeclare an independent depth-backed comparison of price displacement at entry, structural versus first-reversal exits and fixed versus structure-aware targets. Keep all strategy, promotion and risk rules in place until review. [Trade and replay audit](TESTING_AND_ACCEPTANCE.md#rc14-running-trading-performance-audit)

## Standalone rc.14 market evidence and Home scanner activity

rc.14 is verified and staged at `tmp/rc12-consolidated-acceptance/standalone/releases/0.1.0-rc.14`. It ships the Home scanner panel and the market evidence fixes. The 191 earlier abstentions comprised 161 general candle/depth rejections and 30 additional Momentum Surge input rejections. The original records do not identify the exact upstream cause for each. Development verified three coverage issues: warmup favored slower intervals over the required 1m history, unusable idle shared books could suppress a fresh depth sample, and the three-cycle analysis cadence could alias a six-page catalogue. Feed retirement removes the old executable book and runtime samples. Shared candles and completed context survive independently until their existing cache eviction or freshness boundary.

The fix keeps closed 1m warmup within the existing context budget, revisits flat catalogue pages fairly, and samples idle depth after candle acquisition when needed. Candle caches retain actively reused windows within the original eight-series cap and can retry an incomplete window after five seconds. Open-position protection, strategy rules, capital and live lock still apply. Ten focused engine checks, the engine typecheck, packaged scanner and evidence fixtures, asset checks and `-Verify` passed. Active rc.14 coverage and RSS are unmeasured. The running rc.13 session, release and ledgers were left alone. [Acceptance evidence](TESTING_AND_ACCEPTANCE.md#rc14-market-evidence-and-scanner-activity)

After rc.13 reaches **SAFE TO EXIT** and the operator closes its launcher, run from the Development root:

```powershell
Set-Location -LiteralPath '.\tmp\rc12-consolidated-acceptance\standalone\releases\0.1.0-rc.14'
.\Start-Arbix.ps1 -Verify
.\Start-Arbix.ps1 -ExpandedGuardedResearch -Backup
.\Start-Arbix.ps1 -ExpandedGuardedResearch
```

At `http://127.0.0.1:5173/`, review the stopped profile and start manually when ready. rc.13 and the backup remain available for rollback after a clean stop. [Runbook](PRODUCTION_RELEASE_RUNBOOK.md#rc14-market-evidence-and-scanner-activity)

## rc.13 running-session inspection and Home scanner activity

December 31 read-only inspection of expanded session `2746d697-2841-4f35-b9b8-a7898d754343` found the scanner and publisher checks advancing. At `10:25:53.102Z` the scanner completed a cycle with 75 of 139 eligible catalogue rows screened in the current pass. Idle Spot candidates rotated during recovery. Futures produced analysis while its executor stayed parked. The session had zero entries and order-admission attempts at the later check. At `10:22:05Z`, the retained session Timeline had 513 strategy decisions, all abstentions. The detailed reasons and measurement limits are recorded in acceptance. [Running-session evidence](TESTING_AND_ACCEPTANCE.md#rc13-running-session-and-scanner-activity)

Development Home now shows pass progress, in-flight and completed cycle times, the latest strategy evaluation, counts and abstention reasons. It uses the existing terminal refresh and bounded in-memory session counters. The running standalone bundle, process and paper ledgers were left alone. Focused engine and dashboard checks passed. The panel is source-only. Review it in Development after the operator ends the existing standalone session and releases port 5173.

## Standalone rc.13 continuous recovery and strategy audit

rc.12 applied a 60-second startup deadline even with Manual Stop, required both idle Spot books to be fresh when flat, and did not nudge stale sockets during preflight. The separate running outage path allowed one rotation before drain. The operator's incident was reproduced as a read-only `SAFE_TO_EXIT` snapshot with the preflight timeout message, zero entries and zero exposure. A prior session captured stale PUMP/USDT depth and a WebSocket 1006 close before the one replacement attempt. The individual socket diagnosis for each preflight timeout and the upstream cause of the disconnect remain unknown. [rc.12 read-only observation](../tmp/rc13-reliability-acceptance/rc12-session-observation.json)

rc.13 keeps operator-started continuous guarded research waiting while initial evidence is missing, then reconnecting if live paper observation loses freshness. It uses the existing session cadence with bounded backoff, coalesced public refresh, product-scoped REST cooldowns and rotation of unavailable idle candidates. Open-position feeds, recovery and exits remain active. Entries still require synchronized, scoped evidence and current risk checks. The explicit Stop, financial risk limits, recovery latches, RAM/CPU guards and any chosen paper duration still apply. The expanded profile default supports ten session entries or a blank entry limit in Manual Stop. A tighter saved operator cap still applies. The separate ten-position concurrency cap and 5-second minimum shared cooldown are enforced.

Audited all seven strategy paths and verified the hashes of all 13 existing holdout reports. Four original rules recorded no closed holdout trades. Breakout closed four at +0.059324658256 USDT expectancy per close. SMC closed twenty at −0.054561919628 USDT per close with one unresolved simulation separate from closed P&L. Momentum Surge has no independent holdout result and remains deliberately research-only. Fixed strategy targets, overlapping gates, sparse multi-timeframe evidence and modeled fee assumptions still limit interpretation. No strategy rule or promotion gate changed. [Strategy audit and verification](TESTING_AND_ACCEPTANCE.md#rc13-continuous-recovery-and-strategy-audit)

The package verified 1,443 files and native SQLite. Packaged recovery ran on deterministic fixtures and opened only copies of the expanded backup. The running rc.12 launcher and its ledgers were left alone. After it reports **SAFE TO EXIT**, press Enter in its original terminal. Confirm code 0, then back up and start rc.13 on the same external state. Open Home and select **Manual Stop** with the desired **Max entries** value. Blank means unlimited when no saved cap applies. No market Start was sent during verification. Supervised rc.13 connectivity and strategy performance remain unverified. Futures Demo is deferred and live trading stays locked.

```powershell
Set-Location -LiteralPath 'D:\Dream\arbix-ai-starter\arbix-ai\tmp\rc12-consolidated-acceptance\standalone\releases\0.1.0-rc.13'
.\Start-Arbix.ps1 -ExpandedGuardedResearch -Backup
.\Start-Arbix.ps1 -ExpandedGuardedResearch
```

## Standalone rc.12 expanded guarded research

**Reconciled rc.11.** Session `6be50020-7ab0-4166-8d7d-ea0c5d02098f` settled four Spot positions for **−0.27308468 USDT net** with **0.069219937 USDT** fee-equivalent. ENJ and both ENA positions closed by SL. The final PUMP exit was a session drain at `2026-12-31T06:06:22.715Z` (12:06:22 PM Dhaka). Spot finished flat with 19.37888334 USDT cash and −0.62111666 USDT cumulative realized P&L. Futures finished flat with 20 USDT, zero fills, fees or funding. Both ledgers were stopped with no active writer or unresolved exposure. The original hashes remained stable. [Reconciliation and migration receipt](../tmp/rc12-consolidated-acceptance/migration-receipt.json)

**Expanded balances.** The isolated rc.12 state carries forward every position, fill, receipt, session and loss. Two separately audited +80 USDT simulated contributions create 100 USDT allocations. Spendable Spot cash is 99.37888334 USDT after its existing losses. Futures available margin is 100 USDT. The combined exposure cap is 200 USDT with at most ten open positions and at least five seconds between admissions. The existing 0.30 USDT Spot and 0.50 USDT Futures position loss ceilings and 2 USDT portfolio loss guard keep applying. Monthly locks, reservations and the UTC risk clock retain their meaning. Home labels the contributions outside trading P&L.

**Leverage and strategy scope.** Expanded paper considers 1× Conservative, 2× Normal, 3× Strong and 5× High Confidence for the same candidate notional and stressed loss, choosing the lowest eligible level. Higher bands need a fresh, fee-matched, independently reviewed symbol, strategy version and direction. They use current market regime, volatility, spread, liquidity, open interest, mark/index basis, funding, available margin and liquidation distance. 5× also needs explicit scoped approval. Without a matching review, at most 1× may qualify. Futures is parked in the prepared state because fresh reviewed contract terms were unavailable. The six prior strategy workflows continue. Momentum Surge remains research and replay only. Advanced SL/TP management, the distinct entry pause and the session-scoped decision timeline ship in rc.12.

**Launch.** rc.12 is staged with its external research copy and a verified expanded-state backup. The immutable package and native SQLite verification passed. It served all 11 routes with the application stopped, released the API port and writers on graceful exit, and sent no exchange requests. The rc.11 release and original state remain available as the rollback pair. [Acceptance evidence](TESTING_AND_ACCEPTANCE.md#standalone-rc12-expanded-guarded-research) · [Operator guide and rollback](PRODUCTION_RELEASE_RUNBOOK.md#rc12-expanded-guarded-paper)

```powershell
Set-Location -LiteralPath 'D:\Dream\arbix-ai-starter\arbix-ai\tmp\rc12-consolidated-acceptance\standalone\releases\0.1.0-rc.12'
.\Start-Arbix.ps1 -ExpandedGuardedResearch
```

Open [Home](http://127.0.0.1:5173/) and confirm **STOPPED**, the allocations and the retained loss before any manual Start. Supervised rc.12 market behavior, elevated Futures leverage with actual reviewed evidence, Futures Demo, and Production order replacement and acceptance remain open. Live trading stays locked.

## Momentum Surge research and entry pause

Development registers **Momentum Surge & High-Volume Breakout v1** in Markets, Strategies and Backtesting. It measures rolling 1m, 5m and 15m moves from 45 contiguous closed 1m candles and checks only same-product, post-confirmation executable depth. The version 1 research manifest accepts `surgeThresholdsPercent`, with `[10, 20, 30]` by default and higher custom tiers. Wick-only spikes, exhaustion, weak volume or turnover, thin depth, wide spreads, adverse imbalance and excessive slippage cause abstention. Spot downside is inventory-only and Futures LONG and SHORT use independent evidence. The new rule is observation and replay only, outside guarded and approved paper admission. The six existing strategies, shadow cohort and historical validation results retain their existing scope.

On the updated Development Home page, **Pause New Entries** closes the shared Spot and Futures admission gate for the current session. Public refresh, screening, SL/TP, recovery and the original session limits continue. **Resume New Entries** requires the current market and risk checks again. **Stop & Drain** is the separately confirmed settlement action. rc.11 retains its original controls and was outside this work. No build or market session ran. A future Development launch needs the matching dashboard bundle. [Research settings](RESEARCH_WORKSPACE.md#momentum-surge-research) · [Verification](TESTING_AND_ACCEPTANCE.md#momentum-surge-and-paper-entry-pause)

## Advanced paper position management

Development adds independent profit management for newly opened continuous guarded research positions on Spot and USDⓈ-M Futures. The first optional reduction uses fresh executable depth at one original stop-risk unit of favorable movement and caps the debit at half the original position. The remainder keeps its existing TP and hard-stop workflow. An adjusted stop can recover modeled remaining costs or follow confirmed structure, and may only tighten. Structural invalidation requires a confirmed post-entry BOS or CHOCH in the opposite direction and supporting 1h or 4h context. Existing SL/TP, holding limits, risk guards and recovery retain priority.

Each product ledger persists the initial stop and size, the single partial reduction, stop adjustments and changed structure decisions. Legacy positions without an initial management record retain their prior workflow. During stale or disconnected protection, optional reductions and adjustments wait for fresh evidence. Existing hard protection and reduce-only recovery remain available. Native replacement is blocked until there is a verified Binance handoff that preserves protection for the reconciled quantity. Live trading stays locked.

Development fixtures passed. The running standalone rc.11 release, processes and state were outside this work. No release was built. Review the changes on isolated Development ledgers before any later release or market validation. Spot schema version 5 and Futures version 2 add an audit table. Use a matching pre-upgrade backup for any rollback to an earlier engine. [Verification](TESTING_AND_ACCEPTANCE.md#advanced-paper-position-management)

## Continuous guarded paper duration and positions

**rc.10 diagnosis.** The packaged profile supplied an implicit 60-minute cap. Spot refused scope changes with open inventory, the detailed scanner always selected a held position, and the continuous Futures sampler skipped entry candidates while a contract was open. Those restrictions acted outside the shared entry cooldown and the combined position gate.

**Available in standalone rc.11.** Guarded research offers 30, 60 or 120 minutes, or Manual Stop when no duration cap is saved. Edit or clear the cap under **Settings → Session duration limit · minutes** while stopped, flat and reconciled. The default five-entry limit remains. One detailed scan per tick alternates held positions with enrolled and broad candidates. Spot retains every held book while replacing idle subscriptions, with at most two idle candidates and ten Spot books total. Futures can sample a new contract between protection reads when freshness permits. Each entry still uses the synchronous paper ledger transaction, fresh balance and aggregate risk checks, the saved cooldown and the lower of the configured position limit or ten.

**Release verified.** Reused dashboard `build-1ePJb1`. `-Verify` passed all 1,439 manifest entries and native SQLite. Chromium verified the duration choices, saving a 60-minute cap and clearing it. Audit readback confirmed that only the duration cap changed. The packaged fixture held two Spot and two Futures positions in one session under the shared cooldown and capital guards. An independent Spot stop settled only that position, and a reopen preserved the other three positions and both recovery latches. Manifest SHA-256 is `10c53ca0e9e986d867f8d6d362d899c71b15523e23e8784e22be436b00db21ae`. The operator's ledgers, configuration and backups were left untouched. Live trading remains locked. No operator session or exchange request ran. [Release evidence](TESTING_AND_ACCEPTANCE.md#standalone-rc11-duration-controls-and-concurrent-execution)

After safely closing the current launcher and verifying a backup, launch the new version from Windows PowerShell. Keep rc.10 and its state backup available for rollback. If the existing ledger opens in **RECOVERY REQUIRED** with exposure, use **Reconnect & Resume Monitoring** to retain its managed protection. Start a new session only after the existing recovery checks permit it.

```powershell
Set-Location -LiteralPath 'D:\Dream\arbix-ai-starter\arbix-ai\tmp\lightweight-paper-20261230\standalone\releases\0.1.0-rc.11'
.\Start-Arbix.ps1 -ContinuousGuardedResearch
```

[Home](http://127.0.0.1:5173/) · [Settings](http://127.0.0.1:5173/settings) · [Backup and rollback](PRODUCTION_RELEASE_RUNBOOK.md#backup-update-and-rollback)

## Trading Decision Timeline and held-out snapshot

**Standalone rc.10 verified.** Release `0.1.0-rc.10` is published beside rc.9 in `tmp/lightweight-paper-20261230/standalone/releases/`. The standalone verifier passed all 1,439 manifest files and native SQLite. The release contains dashboard `build-1ePJb1`. Its Manifest SHA-256 is `59366d8c859369c54c8518c1efc58d15f38092b0bc8cc3e23f94a00e6635ff05`. The copied-ledger check preserved 12 fills, 10 admission records and six historical closed positions. Distinct test UUIDs persisted on reopen. Isolated Chromium rendered the Timeline, strategy settlements, Dhaka AM/PM, raw UTC and the saved UTC display override. The existing listener on port 5173 and the original research writers were left alone. No market session, order or operator-state migration ran. [Acceptance](TESTING_AND_ACCEPTANCE.md#standalone-rc10-timeline-and-history)

After the existing launcher is safely closed, verify a backup from the prior release before the first use of rc.10. Keep rc.9 and its compatible backup available for rollback. Open the new package with the existing external configuration. The dashboard remains **STOPPED** until manual Start.

```powershell
Set-Location -LiteralPath 'D:\Dream\arbix-ai-starter\arbix-ai\tmp\lightweight-paper-20261230\standalone\releases\0.1.0-rc.10'
.\Start-Arbix.ps1 -ContinuousGuardedResearch
```

Open [Strategies](http://127.0.0.1:5173/strategies) for the Timeline. Live trading remains locked. [Backup and rollback](PRODUCTION_RELEASE_RUNBOOK.md#backup-update-and-rollback)

New unified paper and guarded research Starts persist a UUID separately from their start time. Admission, fills, funding and recovery receipts can reference it even across operator restarts. Older timestamps remain searchable. Shadow and configured replay runs have their own durable UUID receipts. The existing Timeline defaults to Bangladesh time and preserves exact UTC in the timestamp details. New fills retain the confirmation-time technical, multi-timeframe, SMC, volume, book and news evidence that was actually observed, alongside order sizing and risk evidence. Missing or expired inputs remain unavailable. The Timeline shows the recorded trigger and keeps strategy, SL, TP, session drain and operator recovery exits distinct. Financial outcomes still come from the existing ledgers.

Strategy reporting groups settled Spot and Futures positions by strategy version and displays net USDT, expectancy, drawdown on the settled close sequence, and sample size. It considers the latest 1,024 matching closes and counts a partial exit only when its position finally settles. Legacy fills and evidence remain intact. The existing capped observation ring and on-demand API are retained. The ordinary Spot ledger adds the existing fill-evidence table through a forward migration. Keep a pre-upgrade backup for an older binary.

**Frozen validation input.** `tmp/timeline-held-out-20261231/validation-index.json` was rebuilt from the predeclared, saved depth-backed campaign and loaded successfully. It contains 13 of 13 historical windows across 24 instrument-strategy scopes. The largest held-out sample is six closes. The snapshot records SHA-256 hashes for the plan and source reports and contributes no strategy approvals. Set `ARBIX_RESEARCH_VALIDATION_PATH` to this snapshot before a separately planned read-only research review. No launcher, market session, replay or release build ran for this change. [Workflow](RESEARCH_WORKSPACE.md) · [Verification](TESTING_AND_ACCEPTANCE.md#decision-timeline-sessions-evidence-and-held-out-snapshot)

## Spot Production readiness and shared market intelligence

**Source staged under the live lock.** The Spot candidate cycle uses the existing ranked research workspace and requires both current reviewed Spot evidence and a separate live approval. Its entry enablement has no session deadline. It reuses the native journal and OCO contract, with a dedicated Spot ownership baseline, fresh scoped balance, rules, commission and depth checks, durable reservations, the aggregate ten-position default and existing cooldown. It blocks unknown orders and same-asset cross-product exposure. Trading Disable stops new entries. Protected shutdown does not cancel the exchange orders. The existing standalone launcher remains paper-only. Its Dhaka clock and Trading Decision Timeline are retained.

**Independent product analysis.** Spot and USDⓈ-M share closed-candle, price-action, SMC, indicators and news calculations. Each uses its own product-qualified market data and directions. Futures now exposes fresh mark/index basis from the existing premium index sample alongside funding and open interest. Margin and liquidation still require the reviewed Futures inputs. A Spot signal cannot stand in for a Futures decision. Futures Demo is deferred and Futures live execution remains locked.

**Still open.** The Spot Production assembly is outside the running server and standalone release. Review the local vault handoff, actual account evidence and multi-position request limits under separate authorization. Verify populated restart, signed user-data recovery, fee assets and residual inventory, and the operational response to an unprotected fill. A missing or ambiguous result keeps entries blocked. No Production account was accessed and no release was rebuilt. The accepted Spot Testnet scenario is closed and its journal remains intact. [Focused evidence](TESTING_AND_ACCEPTANCE.md#spot-production-source-preparation-and-product-isolation)

The verified rc.10 launch and rollback steps are above. A qualifying strategy still requires at least 10 held-out and 5 reviewed paper closes, separately positive aggregate net results and explicit operator approval. [Evidence review](RESEARCH_WORKSPACE.md)

## Spot Testnet account parsing and local time

The first authenticated retry reached `/api/v3/account` with HTTP 200 and failed at inventory parsing. The source required ASCII `balances[].asset`. Binance documents a UTF-8 faucet asset distributed to all Spot Testnet accounts. That asset reproduced the decoder failure with valid balance decimals. Spot Testnet now shares the bounded Unicode identity validator, including for open-order symbols. Free and locked balances remain mandatory, duplicates fail closed and exact decimals are preserved. [Binance Testnet changelog](https://github.com/binance/binance-spot-api-docs/blob/master/testnet/CHANGELOG.md#2025-12-18) · [Account response schema](https://developers.binance.com/en/docs/catalog/core-trading-spot-trading/api/rest-api/account)

Retry from the Development checkout with the existing key at the masked prompts. Failure output can include a fixed schema `field` and an allowlisted `issue` alongside the existing transport diagnostics. It contains no private values and writes no receipt on failure. The probe uses GET on the existing pinned Spot Testnet host.

```powershell
.\scripts\Check-ArbixTestnet.ps1 -Product Spot
```

**Authenticated Spot Testnet inventory PASS.** The operator ran the corrected probe on 2026-12-30 at 16:09:17.218 UTC (10:09:17 PM in Bangladesh). The sanitized summary reported 550 asset rows, zero open orders and zero positions. The receipt explicitly limits acceptance to inventory and records `orderSubmissionAuthorized: false`. Any Testnet order testing remains a separate approval gate.

**Development dashboard browser PASS.** Prepared `build-R9kHuC` once, verified its receipt and matched every served asset byte for byte. Chromium confirmed all 11 sidebar routes, Dhaka 12-hour defaults, system timezone selection, UTC 24-hour preferences across reload and original UTC timestamps. Home, Spot and Futures reporting use the selected calendar. Financial risk resets remain UTC. The stopped preview exited with code 0, opened no paper ledger and released port 5173. To reopen this verified bundle while the source still matches, run `.\scripts\Start-Arbix.ps1 -Preview` and open [Settings](http://127.0.0.1:5173/settings). [Verification](TESTING_AND_ACCEPTANCE.md#spot-testnet-inventory-parsing-and-operator-time) · [Canonical launcher](CENTRAL_APPLICATION_RUNBOOK.md#prepare-and-launch)

## Spot Testnet native protection preflight

**Isolated transport implemented.** The Development launcher `.\scripts\Start-ArbixSpotTestnetProtection.ps1 -Mode Plan` is GET-only and prepares one ETHUSDT Spot Testnet scenario in a dedicated journal. The transport pins the Testnet host, uses independent masked credentials, records the virtual ownership baseline and attributes fill and fee deltas before calculating protection. The single-attempt journal retains client IDs, acknowledged exchange IDs, OCO quantity, and reservations through ambiguous outcomes. The standalone Production launchers and their live lock are untouched.

**Authenticated Plan PASS.** At 16:36:33.229 UTC, the corrected launcher reconciled the virtual ownership baseline and generated scenario `265124742cd614d2` for **0.0034 ETH**, buy limit **1,576.65**, take-profit **1,655.49** and stop trigger **1,568.76 USDT**. The fresh account showed **10,000 available virtual USDT** and zero reviewed ETHUSDT fee rates. The plan reported **5.36061 USDT** principal, **5.373972 USDT** reserve and **0.196671 USDT** conservative stressed loss. Its result explicitly recorded `orderSubmissionAuthorized: false`. `Execute` always prepares a fresh account-and-market plan and requires the exact local `APPROVE SPOT TESTNET <code>` within 90 seconds. `Reconcile` uses GETs only and cannot resubmit. [Launcher, approval and recovery procedure](PRODUCTION_RELEASE_RUNBOOK.md#supervised-spot-native-protection-scenario)

**Public market and scoped account reads verified.** Selected ETHUSDT for the proposed Testnet scenario. Public Spot Testnet showed trading and OCO enabled, a 0.01 USDT tick, a 0.0001 ETH lot, and 5 USDT minimum notional including market orders. At 16:20:11.897 UTC the operator's scoped GET showed 10,000 virtual USDT and 1 virtual ETH free, both with zero locked, account trading permitted, zero open orders and 549 positive non-quote balances. The corrected commission read verified 0 for taker buys, maker sells and taker sells without relying on discounts. Those figures apply to the observed Testnet account and symbol. Existing holdings still require an explicit ownership baseline.

**Proposed scenario.** One 0.0034 ETH LIMIT IOC BUY at the sampled 1,574.73 USDT ask has a 5.354082 USDT principal. The example SELL OCO uses 1,653.47 USDT LIMIT_MAKER and a 1,566.85 USDT STOP_LOSS trigger, sized from the actual reconciled fill after fees and lot rounding. At the planned 1,562.93 USDT stress price and witnessed fee rates, modeled loss is 0.04012 USDT for all 0.0034 ETH sellable, or 0.196413 USDT if only 0.0033 ETH is sellable and the remainder has zero realizable value. The scenario requires a verified stressed loss of at most 0.30 USDT and a reserve within 20 virtual USDT and the existing 50 USDT combined ceiling. Refresh the snapshot before any approval. [Full scenario and restart checks](PRODUCTION_RELEASE_RUNBOOK.md#supervised-spot-native-protection-scenario)

**Spot Testnet entry, native protection and open-position restart PASS, operator-reported.** ETHUSDT intent `265124742cd614d2` remained `PROTECTED` after restart with **0.0034 ETH**, Binance entry ID `6463842` and OCO list ID `342461`. Preserve the same journal and leave both protective orders on Binance while the local launcher is closed. [Acceptance evidence](TESTING_AND_ACCEPTANCE.md#isolated-spot-testnet-execution-transport)

**Spot Testnet scenario closed.** OCO `342461` completed via stop `6463844`. Target `6463845` expired unfilled. Two signed reconciliation runs returned identical `FLAT` receipts with zero quantity, residue and reservation. A read-only snapshot audit confirmed one settled intent, exactly two unique fills and a final balance of 1 free ETH and 9,999.981062 free virtual USDT after a −0.018938 USDT settlement. The original journal was unchanged by the audit. Keep it as acceptance evidence. [Fill and settlement evidence](TESTING_AND_ACCEPTANCE.md#isolated-spot-testnet-execution-transport)

**Deferred — USDⓈ-M Futures Demo.** The Demo REST public checks timed out from this workspace. When separately resumed, use the official Binance mobile app’s **Futures → … → Demo Trading** or direct [Demo API Management](https://demo.binance.com/en/my/settings/api-management) where available. Use a dedicated Demo HMAC key and run `.\scripts\Check-ArbixTestnet.ps1 -Product UsdM` for signed inventory GETs. Execution remains gated on connectivity, fresh account and market evidence, an isolated order transport and separate native-protection approval. [Futures Demo setup](PRODUCTION_RELEASE_RUNBOOK.md#futures-demo-readiness)

## Standalone rc.9 and Testnet readiness

Standalone `0.1.0-rc.9` is staged and verified beside rc.8 in `tmp/lightweight-paper-20261230/standalone/releases/`. It reuses `build-crPU6s` and needs only the supported Node runtime and a browser. The verified stopped launch used an isolated populated copy. The copied portfolio was rebound to its copied Spot path after the original path guard refused the first launch. The original ledgers, configuration, catalogue receipts, backup set and rc.8 manifest stayed unchanged. The stopped API reported 19.49935778 USDT Spot, 20 USDT Futures, zero active positions and live locked. Both copied writers and port 5173 were released. [RC.9 evidence](TESTING_AND_ACCEPTANCE.md#rc9-standalone-and-native-protection-preflight)

For an approved paper launch, use Windows PowerShell. Take a verified backup before switching. Preserve the backup if rc.9 saves new operator settings. rc.8 does not understand the new policy fields, so a downgrade after such a save needs a verified compatible backup and the original portfolio-path identity.

```powershell
Set-Location -LiteralPath 'D:\Dream\arbix-ai-starter\arbix-ai\tmp\lightweight-paper-20261230\standalone\releases\0.1.0-rc.8'
.\Start-Arbix.ps1 -ContinuousGuardedResearch -Backup
if ($LASTEXITCODE -ne 0) { throw 'Research backup failed.' }
Set-Location -LiteralPath '..\0.1.0-rc.9'
.\Start-Arbix.ps1 -Verify
if ($LASTEXITCODE -ne 0) { throw 'Release verification failed.' }
.\Start-Arbix.ps1 -ContinuousGuardedResearch
```

Open [Home](http://127.0.0.1:5173/) and confirm **STOPPED**. Use the existing external research configuration. Leave Start untouched until the supervised trial is approved. Close from the original launcher with Enter when flat and safe to exit.

The offline exchange contract now supports up to ten native positions, atomic reservations and timed entry pacing. Each additional simulated entry rechecks account-wide inventory, available quote or margin and verified protection on every existing position. Signed read helpers now cover global inventory, paged Spot fills and commissions, bounded Futures order fills and paged Futures funding. These source-side checks remain outside the live application order path. Production still needs authorized exchange integration, durable reconciliation wiring for exchange fills and funding, reconnect/user data acceptance and a confirmed exchange-side drain. Testnet has a separate GET-only masked launcher. No Testnet credentials or orders were used. [Testnet setup and next gate](PRODUCTION_RELEASE_RUNBOOK.md#isolated-binance-testnet-preparation)

## Verified Development preview and Futures ledger integrity

The Futures hash difference is fully explained by SQLite creating the empty Trading Decision Timeline table and its indexes. On forensic copies, the reconstructed pre-change database matched the saved SHA-256 exactly. Applying the existing Timeline SQL reproduced the current database byte for byte. All pre-existing tables matched, including the stopped 20 USDT wallet and zero positions, receipts, fees and funding. The original files, saved backup and earlier read-only copy retained their hashes. No original sidecars or writer markers appeared. Windows Restart Manager found zero current file holders. The historical process at 14:53:34 UTC remains unidentified. [Integrity receipt and verification](TESTING_AND_ACCEPTANCE.md#development-bundle-and-futures-ledger-integrity)

Development `build-crPU6s` was prepared once and passed independent verification. Chromium passed all 11 sidebar routes in the read-only **STOPPED** preview. Labeled browser-only responses verified the separate capital fields, the USD 50 ceiling, default 10-position cap, default five-second cooldown and opt-in 1–15 minute position management including the distinct phase and deadlines. The preview exposed no financial session or editable policy. The same launcher later closed cleanly for rc.9 verification. No paper ledger, feed, order or automation started. [Browser receipt](../tmp/futures-ledger-integrity-kWobm9/browser-receipt.json)

## Post-entry management, admission pacing and native protection

Development source has a continuous guarded paper option of **1–15 Position management minutes**. Leave it blank for the existing immediate drain. The first time or entry-count cutoff closes admission and cancels broad research. **POSITION MANAGEMENT** keeps open-position monitoring and existing protections. At its deadline, a bounded 60-second guarded drain requires fresh, sufficient executable depth for a full legal exit. Unresolved exposure retains its capital and latch. The Timeline records the cutoff and management lifecycle separately from fill receipts and settlement. Both products share a default ten-open-position cap, one underlying exposure across products and a five-second cooldown. The cap and cooldown are audited Settings fields. The entry sequencer checks durable timestamps and keeps partial or pending exits in the count. The existing USD 50 cap and all loss and resource guards still apply.

Production policy is continuous with distinct Trading Enable, Trading Disable, graceful stop, drain and emergency actions. Offline native fixtures now verify OCO and leg IDs, correct one-way and hedge-side Futures protection, restart reconciliation, durable pre-submit capital reservations and read-only recovery after an offline protection exit. Disable and shutdown preserve accepted exchange orders. The fixture handles a single journal-owned native intent. Production account-wide reconciliation, authorized exchange-side drain/emergency implementation, multi-position ownership, Testnet acceptance and release verification remain open. The existing executable still rejects live activation. [Offline cases](TESTING_AND_ACCEPTANCE.md#post-entry-management-capital-pacing-and-native-protection) · [Production requirements](PRODUCTION_RELEASE_RUNBOOK.md#continuous-production-and-native-protection)

**Follow-up.** The stopped Development browser review is recorded above. A supervised paper session with the opt-in window and any Testnet verification require separate approval. The historical rc.8 candidate and replay records remain available.

**Preservation check.** The Spot ledger and all eight replay responses match their recorded hashes. The Futures file was modified at `2026-12-30T14:53:34Z` relative to the older rc.8 receipt. A read-only query of a copy found a stopped 20 USDT wallet, no positions, no receipts, zero trading fees and funding, and an empty `paper_decision_timeline`. The most recent equity and admission observations still predate 14:10 UTC. No port 5173 listener or ledger writer marker was present during the check. The caller responsible for the file change is unknown. This implementation used separate temporary test databases and left the historical originals unopened for writing. Keep the current file and its prior verification receipt for any later reconciliation.

## December 30 post-exit replay and strategy comparison

Read-only review covered all six ENA, PUMP, STRK and ETH positions in the standalone research ledger. Exact timestamps were matched to eight verified Binance 1m/15m candle responses and available historical bid and ask snapshots. No pre-exit target execution was verified. Both ENA positions crossed their targets in later candles. Both PUMP positions printed through their stops before the later target prints. Those ENA and PUMP candles lack size-backed target bids. STRK had sufficient archived bid size above target at 13:45:52.392 UTC, after its confirmed hard-stop exit at 13:22:21.408. ETH sold at 1580.76, 450 ms after the entry deadline, with fresh executable depth and a recorded `session drain` reason. Its later complete 1m peak was 1598.48, short of the 1612.1457 target and the approximately 1598.52 sell break-even on the tick grid. The 0.0000924 ETH fee-and-lot remainder had zero realized proceeds. Both SQLite database hashes match the prior verification. [Full replay and evidence limits](TESTING_AND_ACCEPTANCE.md#december-30-post-exit-binance-replay)

The six guarded positions settled −0.50064222 USDT across five losses and one win. Operator recovery accounted for −0.13100915 USDT, stop and invalidation for −0.23663737 USDT and session drain for −0.13299570 USDT. Independent 1m evidence is separate: SMC had 20 closes and negative aggregate net, Breakout had four closes and positive aggregate net, and the other four strategies had zero closes in the reviewed held-out index. No strategy was promoted or retired. Finer regime comparisons remain blocked by incomplete retained input frames. [Strategy breakdown](TESTING_AND_ACCEPTANCE.md#strategy-comparison-and-evidence-limits)

**Replay follow-up.** This audit proposed a bounded, opt-in position management window. The later working-source implementation and verification are recorded above. The replay itself made no runtime or ledger changes. [Original proposal](TESTING_AND_ACCEPTANCE.md#proposed-bounded-position-management-after-entry-cutoff)

## December 30 completed session review and rc.8 candidate

The completed rc.7 session finished with three entries, three losing closes, zero exposure and net −0.36963307 USDT. STRK closed at its hard stop and PUMP closed on strategy invalidation. ETH sold at 1580.76 USDT at `14:09:31.603Z` on a WebSocket bid. Its `session drain` receipt is 450 ms after the deadline. ETH's gross price gain was +0.036936 USDT before fees and lot residue. Marked residue was approximately 0.14606 USDT, and the settled ETH loss was −0.13299570 USDT. The entries passed recorded experimental admission. Exact historic indicator and volume frames and the specific PUMP continuation predicate remain unavailable. [Forensic review](TESTING_AND_ACCEPTANCE.md#rc7-completed-continuous-paper-session-review)

Standalone `0.1.0-rc.8` is staged beside rc.7 under `tmp/lightweight-paper-20261230/standalone/releases/`. The package includes the Trading Decision Timeline, conservative market readiness during recovery and existing monitoring-only controls. Both typechecks, ten selected engine checks, four dashboard checks and the 1,437-file manifest check passed. Offline use of isolated copies of the finished ledgers verified historical fills, persistent Timeline capture and the packaged monitoring control. Original ledgers and receipts were preserved. No supervised rc.8 operation was started. [Packaged evidence](TESTING_AND_ACCEPTANCE.md#rc8-packaged-timeline-and-recovery-verification)

**Next operator action.** The historical run is flat and its listener has closed. In Windows PowerShell, use the versioned backup before opening rc.8 for a stopped review.

```powershell
Set-Location -LiteralPath 'D:\Dream\arbix-ai-starter\arbix-ai\tmp\lightweight-paper-20261230\standalone\releases\0.1.0-rc.7'
.\Start-Arbix.ps1 -ContinuousGuardedResearch -Backup
if ($LASTEXITCODE -ne 0) { throw 'Research backup failed.' }
Set-Location -LiteralPath '..\0.1.0-rc.8'
.\Start-Arbix.ps1 -ContinuousGuardedResearch
```

Open [Strategies](http://127.0.0.1:5173/strategies) and review **Trading Decision Timeline** using UTC date **2026-12-30** and **Unrecorded session**. These original fills predate session tags. The launch stays stopped until manual Start. Leave it stopped for review and wait for separate approval before another session or Production deployment.

## December 30 rc.7 trade decision and exit audit

Read-only ledger review confirmed PUMPUSDT position 5 closed on `research strategy invalidated` for −0.08452211 USDT and STRKUSDT position 4 closed on `hard stop-loss` for −0.15211526 USDT. Both followed Trend Following v1 with 15m setup confirmation and retained higher-timeframe and SMC context. Both sell receipts used synchronized Binance WebSocket depth. The exact PUMPUSDT continuation frame and predicate were not retained. [Fill and admission evidence](TESTING_AND_ACCEPTANCE.md#rc7-trend-following-exit-audit-and-trading-decision-timeline)

At 13:38:03 UTC the live session reported recovery on BANANA/USDT after WebSocket close code 1006. At 13:38:59 UTC the recovery notice cleared. The watched Spot scope moved from BANANA/RED to ETH/ADA. At 13:46:29 UTC the same session showed three of five entries, two settled losses totaling −0.23663737 USDT and a protected ETHUSDT position with connected, fresh depth and no fallback active. The exact earlier ADAUSDT disconnect sequence is unavailable. rc.7 could momentarily display `marketReady=true` next to an uncleared recovery notice. The working source suppresses readiness and conditional strategy levels until the gate clears.

The new Trading Decision Timeline lives under **Strategies** in the guarded paper dashboard source. It retains up to 1,024 new observations, queries the existing 512-record admission journal and reads original fills without rewriting them. It filters by instrument, strategy, timeframe, session and UTC date. Old records without session or evidence metadata explicitly show that gap. The running rc.7 process, bundle, session and ledgers were left untouched. The timeline and status fix require normal verified preparation and an approved restart after this session is safe to close.

## December 30 rc.7 monitoring without liquidation

Standalone `0.1.0-rc.7` is staged beside rc.6 in `tmp/lightweight-paper-20261230/standalone/releases/0.1.0-rc.7`. During a running session, public-data recovery keeps existing open-position monitoring active and pauses new entries until fresh synchronized data and risk checks pass. On reopening a latched ledger, **Reconnect & Resume Monitoring** restores protection for the retained instruments and freezes new entries. Healthy positions retain quantity and SL/TP. Existing pending exits and fresh valid protection triggers can still settle, including hard risk and holding-time limits. Financial latches remain until flat and explicitly reset. **Reconcile and Drain** and **Stop New Entries** with exposure require confirmation. Performance now groups closed positions and their settled net P&L by exit reason. There was no ledger migration or change to historical P&L. [Verification](TESTING_AND_ACCEPTANCE.md#rc7-non-liquidating-connectivity-recovery)

**Next operator action.** Close rc.6 cleanly from its original console and confirm port 5173 and the writer markers are released. Use an independent Windows PowerShell window to back up the existing research state before opening rc.7.

```powershell
Set-Location -LiteralPath 'D:\Dream\arbix-ai-starter\arbix-ai\tmp\lightweight-paper-20261230\standalone\releases\0.1.0-rc.6'
.\Start-Arbix.ps1 -ContinuousGuardedResearch -Backup
if ($LASTEXITCODE -ne 0) { throw 'Research backup failed.' }
Set-Location -LiteralPath '..\0.1.0-rc.7'
.\Start-Arbix.ps1 -ContinuousGuardedResearch
```

Open [Home](http://127.0.0.1:5173/). A flat, healthy ledger stays **STOPPED** until manual Start. If the ledger reports **RECOVERY REQUIRED** with an open position, choose **Reconnect & Resume Monitoring** to preserve its protection. Keep the launcher open and check [Positions](http://127.0.0.1:5173/positions) for fresh data and retry status. Use the separate confirmed drain only to settle exposure intentionally. The verified rc.6 release and the sibling `state` directory remain in place. Supervised rc.7 recovery and populated rollback remain pending.

## December 30 rc.6 PUMPUSDT settlement

The standalone Spot ledger records PUMPUSDT position 3, exit fill 6, as `operator recovery`, generated by **Reconcile and Drain**. The fill sold 3,435 PUMP at 0.003464 USDT at `2026-12-30T09:54:09.551Z`. Fresh REST depth revision 2011546275 was observed 175 ms earlier. The best bid was between the recorded SL and TP. Gross proceeds were 11.89884 USDT, the exit fee was 0.01189884 USDT and settled net P&L was −0.11172984 USDT. The ledger segregated 0.561 PUMP of sub-lot residue at zero realizable value. Reset requires a stopped, flat ledger and only clears the latch. The running rc.6 snapshot was verified STOPPED and flat with both latches cleared. No request log records the exact time of the reset. [Reconciliation evidence](TESTING_AND_ACCEPTANCE.md#rc6-pumpusdt-reconciliation-settlement)

The dashboard source now explains normal drain, Emergency Stop, reduce-only recovery and flat-only reset separately. The recovery confirmation warns that positions can settle at a loss before SL or TP. Focused checks passed. The running bundle and paper ledgers are unchanged. The earlier instructions to recover this position are superseded by its completed settlement.

## December 30 persistent open-position protection rc.6

The operator reported market-driven rc.5 paper trades. A read-only dashboard check independently confirmed one entry and one retained Spot position in **RECOVERY REQUIRED**. The recorded reason names PUMP/USDT, last synchronized book `2026-12-30T09:01:47.203Z`, WebSocket close code 1006 and exhausted Spot recovery. The underlying network failure remains unknown. rc.5 stopped the product's reconnect loop after the 40-second market grace period or 60-second drain deadline. Both original research latches remain set. Node PID 7660 still held port 5173 at handoff. The running application and ledgers received no mutations. [Observed status](../tmp/lightweight-paper-20261230/standalone-rc6-verification.json)

Standalone `0.1.0-rc.6` is staged beside rc.5 at `tmp/lightweight-paper-20261230/standalone/releases/0.1.0-rc.6`. Spot keeps reconnecting while it holds exposure or is reducing an explicitly reconciled position. Backoff uses jitter and caps ordinary reconnect delays at 30 seconds. Fresh rate-limited public depth can reach the existing guarded reduce-only executor. Cached or historical observations supply no fill. Futures continues its existing public REST protection sampling through transient market failures. Risk checks and fresh synchronized data still gate entries. Normal drain keeps monitoring open positions. Emergency Stop, funding and ledger failures, and interrupted shutdown retain the existing recovery rules. Home, Spot, Futures and Positions show position connectivity separately from financial latches. [Verification](TESTING_AND_ACCEPTANCE.md#persistent-open-position-protection-rc6)

**Next operator action.** Close rc.5 from its original PowerShell launcher with Enter. With the retained latch, the shutdown may report unresolved inventory. Confirm the old process has released port 5173 and both writer markers, then run the following from an independent Windows PowerShell window.

```powershell
Set-Location -LiteralPath 'D:\Dream\arbix-ai-starter\arbix-ai\tmp\lightweight-paper-20261230\standalone\releases\0.1.0-rc.5'
.\Start-Arbix.ps1 -ContinuousGuardedResearch -Backup
if ($LASTEXITCODE -ne 0) { throw 'Research backup failed.' }
Set-Location -LiteralPath '..\0.1.0-rc.6'
.\Start-Arbix.ps1 -ContinuousGuardedResearch
```

Keep the sibling `state` directory and rc.5 release. On [Home](http://127.0.0.1:5173/), confirm **RECOVERY REQUIRED**, then select **Reconcile and Drain** once and keep the launcher open. Watch last fresh data, retry timing and remaining exposure. Reset remains a separate operator action after the ledgers are flat. New Start remains manual. Live-market rc.6 recovery, active resources and populated rollback remain pending.

## December 30 standalone continuous guarded research rc.5

`0.1.0-rc.5` is staged at `tmp/lightweight-paper-20261230/standalone/releases/0.1.0-rc.5`. Plain Node runs the existing continuous guarded research engine and verified rc.4 dashboard bundle. The new launcher switch selects separate research state under `standalone/state/continuous-guarded-research`. Both wallets hold 20 simulated USDT, with a combined USD 50 hard cap and no latches or exposure. The external `standalone/state/config/continuous-guarded-research.json` selects the published Spot and Futures standard fee estimates. The Spot estimate has the same eligibility exclusions and overrides as Development research. Futures stays parked with no reviewed terms. Existing approved configuration and databases matched their original hashes after the smoke run.

The API reported **STOPPED**, initial limits of 60 minutes and five entries, and zero market or news activity. Isolated Chromium verified the 60-minute option, five-entry input and manual **Start Research Session** button. The stopped launcher released port 5173 and both writer markers with exit code 0. The scoped backup verified both research SQLite schemas and their flat balances. Active standalone market admission, fills, recovery and sustained resource use remain unobserved. [Verification](TESTING_AND_ACCEPTANCE.md#standalone-continuous-guarded-research-rc5) · [Closed state and backup](../tmp/lightweight-paper-20261230/standalone-rc5-close-backup.json)

**Next operator action.** Open Windows PowerShell from the Start menu and run the staged release independently of the editor or Codex. Port 5173 was clear after verification.

```powershell
Set-Location -LiteralPath 'D:\Dream\arbix-ai-starter\arbix-ai\tmp\lightweight-paper-20261230\standalone\releases\0.1.0-rc.5'
.\Start-Arbix.ps1 -ContinuousGuardedResearch
```

Keep PowerShell open. On [Home](http://127.0.0.1:5173/), confirm **Continuous guarded research** and **STOPPED**, use **Read resource usage**, select **60 minutes** and **5 max entries**, then click **Start Research Session** once when ready. Use **Stop New Entries** and wait for **SAFE TO EXIT** before pressing Enter in PowerShell. [Standalone profile and backup](PRODUCTION_RELEASE_RUNBOOK.md#standalone-continuous-guarded-research)

## December 30 rc.4 independent operator launch

Port 5173 initially belonged to Development Node PID 17660. The API and read-only SQLite checks agreed that its Spot and Futures ledgers each held 20 simulated USDT, with no reservations, exposure, positions, fills, fees or funding. Both had retained the earlier flat preflight latch. The operator approved the reset. The existing session control reset both latches at 08:08:36 UTC and returned STOPPED with zero exposure. Enter closed the original launcher with `ArbiX API and paper database closed.` and exit code 0. Port 5173 and both Development writer markers released. Read-only post-close inspection verified both Development and both standalone ledgers are stopped, flat and still at 20 USDT each. None has a writer marker or recovery latch.

The verified `0.1.0-rc.4` artifact is unchanged. It supports independent, operator-started ordinary paper profiles and explicitly rejects both continuous profiles when packaged. Adaptive continuous sizing, broad fallback estimates, continuous screening, automatic session news and the experimental admission journal remain Development-only. The standalone state has no reviewed Spot approval file and no reviewed Futures terms. Its local `state/config/paper.json` now enables Spot with automation off and parks Futures by disabling its runtime. The previous config was backed up under `state/backups/paper-before-spot-only-20261230T080757Z.json`. The isolated Futures wallet remains on disk. The 50 USD hard cap, live lock and existing resource checks still apply. [Release procedure](PRODUCTION_RELEASE_RUNBOOK.md) · [Approved paper requirements](TRADING_SESSION_RUNBOOK.md#bounded-supervised-paper-validation)

Launch from a separate Windows PowerShell window opened from the Start menu. That window owns the foreground Node process, so VS Code and Codex can be closed while it runs. The launcher uses the prepared sibling state directory and verifies the built bundle. Port 5173 was free at handoff.

```powershell
$root = 'D:\Dream\arbix-ai-starter\arbix-ai\tmp\lightweight-paper-20261230\standalone'
if (netstat -ano -p TCP | Select-String '^\s+TCP\s+\S+:5173\s+.*LISTENING') { throw 'Port 5173 is in use.' }
Set-Location -LiteralPath (Join-Path $root 'releases\0.1.0-rc.4')
.\Start-Arbix.ps1
```

Open [Home](http://127.0.0.1:5173/) and confirm STOPPED and zero exposure. Keep this prepared configuration stopped pending reviewed Spot strategy inputs for standalone trading. Once applicable approved inputs exist and paper automation is explicitly enabled, set **Session minutes** to **60** and **Max entries** to **5** before the manual **Start Session**. The packaged profile takes limits on manual Start. Development retains its separately audited 60-minute/five-entry limits. During any paper session, use **Read resource usage**, monitor Home and Positions, and retain any reconcile warning. Use **Stop New Entries**, wait for **SAFE TO EXIT**, then press Enter in the external launcher. Confirm the close message, exit code 0 and listener release. The updated standalone configuration was prepared without a launch, rebuild or test rerun.

## December 30 execution blockers and standalone verification

The supervised 60-minute session closed early at 1m 41s when available RAM fell to 1.465 GiB. It was flat with zero fills. Three ETHUSDT conditional BUY samples were captured. Offline pricing reconstruction yielded stressed losses of 0.30627323 and 0.30935590 USDT for two displayed levels at the larger size. The exact rejected quantities and predicates were unavailable. STRKUSDT Futures appeared once as an advisory LONG while Futures was parked. A separate later Start on the previous engine hit a 20-second Binance handshake timeout and the old preflight deadline. Both flat ledgers retained full 20 USDT balances and the old preflight latched both products. [Observed capture](../tmp/continuous-guarded-recovery-20261225-01/capture-60m-2026-12-30T07-27-55-666Z/summary.json) · [Later preflight evidence](../tmp/lightweight-paper-20261230/old-preflight-timeout.json)

Continuous guarded Spot now checks smaller legal sizes with the existing 0.30 USDT stressed-loss and 0.01 USDT expected-net limits and the USD 50 combined cap. The regular fee estimate covers ordinary eligible USDT Spot research instruments with conservative exceptions and reviewed overrides. The journal records specific execution failures, evaluated quantities, depth, fees and risk outcomes. Flat continuous preflight now permits a bounded handshake retry and closes safely on elapsed preflight when financial state is healthy. Retained exposure and existing latches still require explicit reconciliation. Futures remains parked pending current reviewed terms. [Fee configuration](SPOT_FEE_CONFIGURATION.md) · [Verification](TESTING_AND_ACCEPTANCE.md#december-30-execution-blockers-and-lightweight-standalone)

Standalone candidate `0.1.0-rc.4` under `tmp/lightweight-paper-20261230/standalone/releases/0.1.0-rc.4` verified and opened two isolated stopped paper accounts with automation off. Plain Node ran the precompiled server. Standalone idle RSS was 62.5 MiB, heap used 14.3 MiB and external memory 2.9 MiB. In the controlled browser comparison with `rc.3` and the same dashboard bundle, the isolated Chromium process group was 635.9 MiB before and 634.7 MiB after. The dashboard issued six versus one terminal reads over 5.5 seconds. Historical active engine RSS was 154.9–235.7 MiB. A bounded offline book comparison is recorded separately. Comparable active market RSS after the changes remains pending. Keep the standalone runtime independent of editors, coding agents and build tools. The active 150–250 MiB RSS range is a measurement goal. [Release procedure](PRODUCTION_RELEASE_RUNBOOK.md) · [Measurements](TESTING_AND_ACCEPTANCE.md#december-30-execution-blockers-and-lightweight-standalone)

The existing Development cohort reopened with verified bundle `build-rWrEHE`, 20 simulated USDT per product, zero exposure, live locked and saved 60-minute/five-entry limits. At the time of that reopen it showed **RECOVERY REQUIRED** because the old flat latch had been preserved. The later operator-approved reset and clean close are recorded above. [Reopen receipt](../tmp/lightweight-paper-20261230/development-final.json) · [Original ledger backup](../tmp/lightweight-paper-20261230/development-before-reopen/sha256.json)

## December 30 continuous guarded session originally resumed in STOPPED

On base `cfd7cc8` with the existing local recovery fixes, confirmed PID 21488 absent, port 5173 clear and exclusive access to both SQLite file sets. The documented writer recovery command removed both stale markers for the second cohort. All six database and journal files and eight catalogue receipts matched their original hashes after recovery. Preserved the original December 25 outcome in the checksummed `pre-resume-20261230T072121Z` snapshot before reopening the same ledgers. The first cohort and its recovery latches were untouched. [Pre-resume snapshot](../tmp/continuous-guarded-recovery-20261225-01/pre-resume-20261230T072121Z/sha256.json)

The second December 25 session persisted 60 combined equity samples over 30m 0.270s, eight Spot catalogue receipts and four Federal Reserve events with no measured reactions. It ended with both ledgers stopped and flat at 20 simulated USDT each, with zero entries, fees, realized P&L and funding. The exact stop trigger and graceful launcher exit remain unverified. The receipts contain 30–31 Spot liquidity-evidence rows per refresh. They do not supply actual screening or strategy counts. A counterfactual replay of the existing 12 USDT touch-based loss screen on the recorded prices corroborates the narrow scope. The two configured pairs were BTCUSDT and ETHUSDT. BTCUSDT exceeded the 0.30 USDT round-trip loss ceiling at every refresh. ETHUSDT passed that check at every refresh. Per-strategy decisions, higher-timeframe and SMC rejection counts, and missed qualifying setups cannot be reconstructed. No execution defect was confirmed. [Acceptance details](TESTING_AND_ACCEPTANCE.md#second-continuous-guarded-outcome-and-december-30-resume)

`build-orjmZN` verified and was reused for the original stopped launch. Audited revision 2 set 60 minutes and five shared entries under the combined USD 50 cap, with 20 simulated USDT per product, zero exposure and live locked. Futures was parked and five automatic news sources were configured. The stopped sample showed 3.525 GiB RAM available, 48.6% CPU and 85.8 MiB engine RSS. [Original preflight](../tmp/continuous-guarded-recovery-20261225-01/resumed-stopped-preflight-20261230.json)

## Continuous market-data recovery and supervised session staged

The first cohort showed ETHUSDT freshness loss. Its last sampled book timestamp was 21:22:13.172 UTC on December 24. The last successful Spot catalogue was captured at 21:19:31.591 UTC, about 165 seconds before the first recovery-state sample. The retained evidence identifies no WebSocket close, sequence break, REST error or exact last depth message. The old session converted failed readiness directly into a session-wide latch. No Spot candidate met the funded positive-net shortlist checks, so ordinary subscription rotation had no trigger.

On Development base `cfd7cc8`, Spot now blocks entries while depth or rules are stale. A fresh sequence bridge is required before a snapshot can rejoin the execution path. The runtime permits up to 40 seconds for synchronized recovery, followed by one eligible flat replacement scope with up to 30 seconds to synchronize. It retains open-position subscriptions and latches exhausted recovery with unresolved exposure. A flat session with no eligible replacement drains normally. The existing Futures REST retry path covers transient continuous market-data failures. Ledger, funding and teardown failures retain their existing protection. Home reports recovery and catalogue status. Logs identify sanitized WebSocket, sequence, request and candle failures. The News page reports source activity, HTTP failures and zero verified receipts explicitly. [Verification](TESTING_AND_ACCEPTANCE.md#continuous-market-data-recovery)

The second cohort `tmp/continuous-guarded-recovery-20261225-01` opened in STOPPED on December 25 with verified bundle `build-orjmZN`. Revision 1 set 30 minutes, two shared entries, 20 simulated USDT per product and a combined USD 50 cap. Futures was parked and live execution locked. The stopped sample showed 2.830 GiB available RAM, 9.6% CPU and 86.3 MiB engine RSS. [December 25 stopped preflight](../tmp/continuous-guarded-recovery-20261225-01/stopped-preflight.json)

## First continuous guarded acceptance ended on Spot freshness protection

Development checkout `cfd7cc8` on the 2026-12-25 local operator date. One preparation replaced the stale bundle and the canonical verifier independently passed `build-orjmZN`. The first isolated cohort is `tmp/continuous-guarded-acceptance-20261225-01`. Both simulated wallets opened at 20 USDT with zero exposure. Audited policy revision 1 set 30 minutes, two shared entries and NORMAL 1×. Futures was parked because current reviewed terms were unavailable. The combined USD 50 cap and the live lock remained active. [Stopped preflight](../tmp/continuous-guarded-acceptance-20261225-01/stopped-preflight.json)

After the operator clicked Start, the session reached RUNNING at 21:07:30.272 UTC and enrolled ETHUSDT Spot. It saved four verified-source Spot catalogue receipts and reached 93 of 93 eligible rows in its widest screen. Detailed decisions were retained for 44 instruments. ETHUSDT produced evidence across all six configured timeframes and all six strategy families. Three of five publisher feeds responded. The SEC and Ethereum Foundation feeds remained unavailable and no qualifying news event was recorded. Ten sampled conditional Futures evaluations were analysis only. No Spot setup qualified, and no subscription rotation or fill occurred.

The runtime reported loss of fresh session market data and entered RECOVERY REQUIRED, first sampled at 21:22:16.856 UTC. That is 14m 46.584s after RUNNING and before the 21:37:30.272 UTC deadline. The exact cause of the ETHUSDT freshness loss is unknown. Across 142 running samples, starting about 31.870 seconds into the window, minimum available RAM was 1.820 GiB, sampled peak CPU 64.3% and engine RSS peak 235.7 MiB. The original launcher received Enter and exited with code 1 because of the durable recovery latch. Port 5173 and both SQLite writer markers released. Both ledgers reopened read-only with 20 USDT each, zero positions or fills, zero fees, funding and realized P&L, and both latches retained. [Summary](../tmp/continuous-guarded-acceptance-20261225-01/acceptance-summary.json) · [Shutdown evidence](../tmp/continuous-guarded-acceptance-20261225-01/shutdown-evidence.json)

Keep the original acceptance ledgers and latches intact as failure evidence. [Acceptance record](TESTING_AND_ACCEPTANCE.md#first-continuous-guarded-paper-acceptance)

## Task 2 trading intelligence and continuous guarded research

Development base `0566a55` plus the preserved Task 1 working tree. The continuous session now evaluates closed 15m experimental setups with 1D previous-day levels, 4H confirmed structure and zones, 1H price action, and optional 5m/1m context. Confirmed directional evidence can constrain entries without requiring universal timeframe agreement. Stock chart, strategy, news and paper pages share the existing terminal. Approved-paper scopes keep their existing strategy versions and approval requirements.

The separate continuous guarded profile has 20 USDT per product, 30/60/120 minutes or manual Stop, and an optional shared entry cap. Flat Spot can rotate its bounded subscriptions after a funded setup appears. Open inventory keeps its subscriptions. Futures selects among contracts with current reviewed terms, uses NORMAL 1× and parks when healthy, flat and unavailable. The guarded executors retain durable fills, fees, reserves, funding, SL/TP and recovery. A confirmed tightener may improve a stop only within the existing executable and protection checks. The dashboard session totals count completed ledger positions.

News is scheduled through the operator session, uses bounded publisher reads, persists a small attributed event and reaction cache, and shows explicit source failures. Verified evidence can block a trade. Reaction windows show measured price, volatility and volume where sufficient closed Binance candles exist. Publisher reachability, coverage, and actual supervised market operation remain unverified. Sources with no authorized feed need the reviewed receipt inbox.

**Next operator action.** Follow the new continuous guarded runbook in an isolated directory. Prepare and verify one dashboard bundle, then supervise 30 minutes with a two-entry cap. If current reviewed Futures terms are unavailable, start with Spot only when its funded eligibility passes. Continue existing 1m approval evidence separately. Task 3 remains continuous-paper acceptance, live execution safety and Production release. No live execution is authorized. [Runbook](TRADING_SESSION_RUNBOOK.md#continuous-guarded-paper-research) · [Evidence](TESTING_AND_ACCEPTANCE.md#continuous-guarded-research-and-trading-intelligence)

## Continuous approved paper runtime

Development base `0566a55` with local changes. `ARBIX_CONTINUOUS_PAPER=1` adds manual-start approved paper with 30, 60 or 120 minutes, or manual Stop. The optional shared entry count remains subordinate to saved operator caps. It refreshes public Binance evidence in session before the 300-second expiry, independently per market, and screens the full eligible catalogue in bounded pages. One detailed 1m/5m review per tick prioritizes open positions. The existing executors take approved and funded entries. Spot selects up to two pairs at Start, and Futures can reuse a reviewed strategy plan only on a distinct confirmed setup. The session keeps discovering setups after settlement while its entry and risk gates allow it.

The combined USD 50 exposure cap, loss budgets, host guards and existing protection and recovery paths still apply. Flat, healthy Futures can remain parked while eligible Spot uses its existing ledger and combined portfolio checks. Public refresh cannot supply a missing reviewed Futures bracket, funding cadence or strategy approval. Experimental guarded research stays isolated with its prior caps. Live execution stays locked. The new mode has focused offline evidence. Public sessions, profitability and Production remain unverified. [Acceptance](TESTING_AND_ACCEPTANCE.md#continuous-approved-paper-runtime)

**Next operator action.** Use an isolated Development profile and provide current reviewed Spot approvals and fees first. Review the optional Futures inputs separately. Verify one dashboard bundle, then follow the continuous runbook to start a supervised 30-minute paper session with a small entry cap. Do not treat an abstention as an execution or profitability pass. [Operator commands](TRADING_SESSION_RUNBOOK.md#continuous-approved-paper)

This entry records the Task 1 baseline. The current Task 2 scope and pending Task 3 are above.

## Binance connectivity egress diagnostic (offline verified)

Development HEAD `0566a55` with uncommitted test and documentation updates. On 2026-12-25 UTC, added a lightweight read-only account connectivity diagnostic to the existing loopback account card and API. The dashboard displays the trigger, UTC check time, a validated public egress IP or fixed lookup failure, and a clear warning to compare the IP allowlist, key permissions and credentials in Binance API Management. It never changes Binance API permissions or IP restrictions automatically.

- **Trigger and bounds.** An explicit **Check public egress IP** request or a Binance `-2015` response starts one bounded unauthenticated public HTTPS lookup (2.5-second timeout, 1 KiB response cap, redirects rejected, no API key, signature or credentials). A local 15-second diagnostic cooldown applies, and simultaneous refresh/diagnostic calls are rejected. The signed refresh is never retried. Structured numeric HTTP status and Binance code metadata remain internal, detect `-2015`, and map HTTP 401/403 plus codes `-2014`/`-2015` to the existing allowlist/egress-IP guidance. No continuous polling or background service was added.
- **Preserved refresh and safety.** Permission-first signed GET transport, the shared 15-second refresh cooldown across products, 60-second snapshot expiry, at most five requests per product refresh, rate-limit skip/backoff and combined USD 50 safeguards remain unchanged. Sanitized diagnostics contain only fixed messages and a validated IP; credentials, signatures, signed URLs, raw Binance responses and account data remain hidden.
- **Independent Spot continuation.** Guarded Spot research keeps its dedicated Spot ledger, public Spot data and existing sizing, protection, recovery and portfolio guards without private Futures account evidence; the private reader remains disabled in that profile. Combined integrated research still requires fresh reviewed Futures inputs and the unchanged combined guards.
- **Verification.** Engine and dashboard typechecks passed. Focused serial engine cases passed (76 cases across account, private transport, server config, operator settings, Spot runtime and paper session), and all 20 `TradingTerminal.test.tsx` dashboard cases passed. No authenticated Binance request, browser visual check, build, launch or ledger write ran in this batch; the live public lookup and operator UI still need supervised verification on the next account-only launch. [Acceptance](TESTING_AND_ACCEPTANCE.md#binance-connectivity-egress-ip-diagnostic)
- **Next operator step.** On the next approved account-only launch, use the existing masked prompts, click **Refresh Binance account**, and compare any automatically displayed public egress IP (trigger `-2015`) with the dedicated key's Binance IP allowlist; use **Check public egress IP** for an explicit manual check. Keep the key reading-only. For independent Spot paper work, use a Spot-only profile without requiring Futures account evidence; the integrated preflight remains blocked until fresh reviewed Futures bracket and commission evidence and host headroom are available.

## Integrated guarded refresh blocked on XAUTUSDT read-only account check

On Development base `6e9ebc2` with local changes, the 2026-12-24 refresh attempt did not reach a launchable preflight. Canonical verification passed for `build-vi5xj5`. PID `3984` was absent with no Node process or port 5173 listener, so the existing recovery tool recovered both stale writer locks. The ledgers were not opened by a writer; their DB/WAL SHA-256 values remained unchanged and both remain stopped and flat at 20 simulated USDT.

Fresh bounded public receipts were saved under `tmp/guarded-integrated-reviewed/public-2026-12-24T18-57-04-773Z`: nine HTTP 200 responses observed from 18:57:05.620 to 18:57:07.305 UTC, with a 300-second expiry at `2026-12-24T19:02:05.620Z` to `19:02:07.305Z`. A fresh public futures capital screen at `tmp/usdm-xaut-20261225-preflight` recorded XAUTUSDT as candidate at 18:57:22.542 UTC: 0.002 at 1×, notional 7.23922 USDT, required cash 7.246709207640728 USDT, stressed loss 0.079901407640728 USDT, screen expiry `2026-12-24T19:02:19.066Z`. No reviewed bracket file was produced.

The existing account-only viewer workflow was attempted three times with operator-entered masked credentials. Each XAUTUSDT refresh failed the permission check with Binance HTTP 400 / code `-2015` before returning any account, commission or bracket data. The account-only viewers were closed; the final one released port 5173 with normal shutdown verified. No fresh XAUTUSDT leverage-bracket or commission receipt exists, so `Prepare-AlternativeInputs.mts` could not run and fresh `catalogue.json` / `futures-research.json` were not installed over the expired 2026-12-23 inputs. By the final 19:02:39 UTC sample the 300-second public evidence had expired, no listener or Node process remained, and available RAM was 1.67 GiB of 11.68 GiB (below the 2.5 GiB launch-headroom target and above the 1.5 GiB hard gate). The integrated session was not launched and no manual Start occurred. [Blocked refresh acceptance](TESTING_AND_ACCEPTANCE.md#integrated-guarded-refresh-blocked-on-xautusdt-account-read)

## Earlier ETHUSDT and XAUTUSDT preflight refresh (2026-12-23; expired)

On Development base `6e9ebc2` with local changes, the expired ETHUSDT Spot and XAUTUSDT Futures preflight was refreshed on 2026-12-23 at 19:43:07–19:44:05 UTC without repeating the Binance-wide Spot screen, rebuilding `build-vi5xj5`, changing safeguards or editing the ledgers. The local Node capture saved nine bounded HTTP 200 receipts under `tmp/guarded-integrated-reviewed/public-2026-12-23T19-43-07-383Z`; the initial Futures requests timed out and were retried successfully. The earlier evidence at `public-2026-12-23T19-32-44-659Z`, its saved Binance-wide screen and all prior files were preserved. [Preflight acceptance](TESTING_AND_ACCEPTANCE.md#ethxaut-integrated-guarded-preflight-refresh-and-readiness)

- **ETHUSDT Spot refresh passed.** The preserved Binance-wide screen still selects ETHUSDT as the only liquid fee-supported alternative under the forced `standard-estimate` profile; SOLUSDT is fee-scope-blocked and XRPUSDT failed stressed loss. The refreshed 12 USDT strategy-budget buy filled 0.0079 ETH at 1516.25 for 11.978375 USDT. The base buy fee was 0.0000079 ETH; net inventory was 0.0078921 ETH and the legal 0.0001-step grid exit was 0.0078 ETH, leaving 0.0000921 ETH remainder. Current exit fee-net loss was 0.16352968 USDT under the 0.30 USDT ceiling. Mean-reversion (80 bps, 0.28142566 USDT) and momentum (95 bps, 0.29911396 USDT) fit; trend-following (100 bps, 0.30503603 USDT), breakout/SMC (120 bps, 0.32864639 USDT) and volatility (160 bps, 0.3757892 USDT) remain runtime-denied by the unchanged per-strategy guard.
- **XAUTUSDT Futures refresh passed.** Both directions supported 0.002 XAUT at NORMAL 1×. Gross was 7.1849217851 USDT; conservative required cash was 7.2137764309903 USDT and stressed loss was 0.216832199788516 USDT. The reviewed tier from 18:30:53.562 UTC covered the size at 1% maintenance; public `fundingInfo` and six regular receipts confirmed a four-hour cadence and the standard estimate supplied 0.02% maker / 0.05% taker. Combined modeled exposure was 19.1632967851 USDT under the USD 50 cap.
- **Readiness restored; bundle and ledgers preserved.** The stopped server was restarted to load the refreshed snapshot (Spot `observedAt` 19:43:08.134 UTC; USDⓈ-M `observedAt` 19:44:00.069 UTC) and the flat recovery latch was cleared through the official same-origin `POST /api/terminal/session/reset`; the existing SQLite ledgers remained stopped and flat with 20 simulated USDT each and zero exposure. Available RAM was 2.833 GiB during the refresh and 2.882 GiB engine-reported / 2.88 GiB Windows at 19:45:06 UTC. It dipped to 2.465 GiB engine-reported / 2.421 GiB Windows at 19:46:46 UTC, then recovered to 2.780 GiB engine-reported / 2.782 GiB Windows (2.738 GiB Node) at 19:47:32 UTC, above the 2.5 GiB launch-headroom target; recheck host memory before pressing Start.

The running terminal at `http://127.0.0.1:5173/` returned HTTP 200 with **STOPPED**, both Spot and Futures controls unlatched and `canStart: true`, zero exposure, 20 simulated USDT per product, combined limit `50`, risk budget `40`, remaining loss `2`, 3-minute/1-entry defaults, automation enabled, live disabled and `integrated: true`. Manual Start was not performed. Fresh reviewed market inputs expire at **2026-12-23T19:48:08.134Z**; click **Start Research Session** before that time or refresh the inputs again. [Launch directory](../tmp/guarded-integrated-eth-20261224) · [Ready state](../tmp/guarded-integrated-eth-20261224/ready-state.json) · [Ready health](../tmp/guarded-integrated-eth-20261224/ready-health.json) · [Integrated runbook](TRADING_SESSION_RUNBOOK.md#integrated-guarded-spot-and-futures-research)

## Integrated guarded research implemented offline

Development base `6e9ebc2` with local changes. The same Development application now supports explicit integrated guarded research, with separate 20 USDT Spot and Futures ledgers, one configured instrument per product, one shared entry, and up to three minutes of admission. The six strategy families reuse confirmation-time 1m and 5m evidence. Spot sells only held inventory and Futures uses NORMAL at 1×. Existing executors own fills, SL/TP, fees, funding and recovery. A guarded receipt supplies evidence for independent review. Approved strategy criteria and the live lock still apply. [Operator procedure](TRADING_SESSION_RUNBOOK.md#integrated-guarded-spot-and-futures-research)

Shared candle and funding inputs removed confirmed duplicate work. Screening reuses each bounded page and prioritizes open positions. Home can read host RAM, sampled CPU and engine RSS on demand. Previous XAUTUSDT system measurements reached 1.492 GiB at Stop, 1.295 GiB minimum and 67.8% peak CPU. Process-specific engine and browser memory were never recorded in that trial. This batch observed about 0.955 GiB free initially and 2.396 GiB free of 11.679 GiB total later, with no ArbiX listener on 5173. These are idle host samples. The runtime blocks Start and drains on resource pressure. [Verification](TESTING_AND_ACCEPTANCE.md#integrated-guarded-research-and-resource-gates)

Stage 2 approval, real-market guarded fills and combined Production acceptance remain pending. The earlier ledgers and tapes were preserved. [Original staged plan](../tmp/guarded-integrated-reviewed/preflight-plan.json)

## XAUTUSDT supervised observation completed with resource Stop

Development base `6e9ebc2` with local changes. The operator refreshed XAUTUSDT read-only evidence at 18:30:53 UTC on 2026-12-23. The scoped receipt verified 0.02% maker, 0.05% taker and the applicable first bracket with a 1% maintenance rate. Actual available USDT was zero. After the operator closed the account viewer, the verified existing bundle `build-e7sGLS` served the isolated observation on port 5173. The isolated ledger is `tmp/usdm-xaut-20261224-preflight/futures-observation.sqlite`.

The final public screen used NORMAL risk assumptions at 1× and showed 0.002 minimum quantity and 7.17562 USDT modeled gross and initial margin. Modeled cash including both taker fees and funding reserve was 7.18319386691 USDT. Stressed loss was 0.07935006691 USDT. The application showed a 20 USDT simulated wallet and the 50 USDT cap with both automation flags and live execution off. The exact observed rates supplied the sourced paper model. The private reader was off during the observation. [Preflight evidence](TESTING_AND_ACCEPTANCE.md#xautusdt-supervised-observation-preflight)

The operator started once at 18:35:02.476 UTC. The six strategies abstained across ten detailed samples, with 60 LONG waits and 60 SHORT waits. The monitor requested Stop after 145.933 seconds when available RAM dropped below 1.5 GiB. SAFE TO EXIT was observed after 147.964 seconds. Peak sampled CPU was 67.8%. No runtime market fault or recovery latch occurred. [Outcome](TESTING_AND_ACCEPTANCE.md#xautusdt-supervised-observation-outcome)

The launcher closed with code 0. Port 5173 and the SQLite writer marker released. The new ledger remains stopped and flat with 20 USDT, zero receipts, zero fees and zero realized P&L. The earlier BTCUSDT recovery ledger and latch remain intact. A qualifying setup, natural timed Stop and paper execution were not observed. Before any new approved trial, restore host memory headroom, refresh public and reviewed account evidence, and use the supervised observation runbook. [Ledger receipt](../tmp/usdm-xaut-20261224-preflight/reconciled-ledger.json) · [Operator runbook](FUTURES_PAPER_RUNBOOK.md#supervised-single-contract-observation)

## Futures recovery and next observation preparation

Development base `6e9ebc2` plus local changes. Sanitized endpoint diagnostics and bounded resampling within a manually started flat observation are implemented and offline-verified. The prior trial's exact endpoint is unknown. Its generic error came from the sampler's catalogue/depth/mark path, before the separate runtime freshness guard. The original 20 USDT Futures ledger remains latched and its SHA-256 matches the first reconciliation.

One public screen recorded on 2026-12-23 at 18:17:09 UTC evaluated 923 USDT-margined rows from 983 USDⓈ-M metadata records. At 1×, 94 passed the capital screen, 804 were rejected, and 25 had unavailable evidence. Three bounded closed-candle checks shortlisted XAUTUSDT, PAXGUSDT and TRXUSDT. XAUTUSDT led on observed range and passed public tests at 0.002 minimum quantity, 7.18047450316 USDT minimum gross, 7.18805349399940958 USDT modeled cash and 0.07940373587100958 USDT stressed loss. It has no execution approval. [Public report](../tmp/usdm-capital-20261224-review/capital-report.json)

The initial candidate manifest remains archived locally in `tmp/usdm-capital-20261224-review/observation.json`. The later XAUTUSDT run used refreshed inputs and reused bundle `build-e7sGLS`. [Procedure](FUTURES_PAPER_RUNBOOK.md#refresh-a-capital-screened-observation) · [Acceptance](TESTING_AND_ACCEPTANCE.md#futures-recovery-and-capital-screen)

## First supervised Futures observation

Development base `6e9ebc2` plus local changes. One verified bundle `build-5FPrTD` served the operator's three-minute BTCUSDT Futures observation with automation off, live locked and a 20 USDT Futures paper wallet. The operator started manually. Fresh candles, indicators, SMC, funding and strategy abstentions were observed. The runtime latched for unavailable public market input. RECOVERY_REQUIRED was first sampled at 147.609 seconds, before the deadline. Available RAM and CPU stayed inside the configured sampled thresholds. [Session evidence](TESTING_AND_ACCEPTANCE.md#first-supervised-btcusdt-futures-observation-outcome)

The market-only manifest resolves a startup dependency on an entry plan. It admits no entry plans or automation. Fresh Binance public rules and depth put the minimum legal size at 0.002 BTC and about 93.84 USDT gross notional, outside the cap. The last authenticated bracket evidence expired. Funding cadence and the versioned fee estimate are available. Liquidation and confirmed margin-bracket parity are pending. [Preparation results](TESTING_AND_ACCEPTANCE.md#first-supervised-btcusdt-futures-observation-preparation)

The launcher took the Enter shutdown path and returned exit code 1 for the persisted latch. Port 5173 and both listener and writer ownership released. The read-only SQLite reconciliation confirmed zero positions, receipts and fees and the original 20 USDT wallet. Preserve `tmp/usdm-observation-20261224-btc-launch` with its latched ledger and receipts. The failed REST or synchronization stage is unknown. Capture bounded sanitized diagnostics before seeking approval for another observation. Timed Stop and execution acceptance remain pending. [Ledger receipt](../tmp/usdm-observation-20261224-btc-launch/reconciled-ledger.json) · [Observation controls](FUTURES_PAPER_RUNBOOK.md#supervised-single-contract-observation)

## Canonical launcher and bundle

The repository-wide migration removed the retired default SQLite schema from the Development and Production execution path, the unused Vite observer proxy and the former dashboard preparation entry. The current SQLite layer takes an explicit product schema. Original review exports and migration definitions are in the archive. Financial ledgers, tapes, receipts and Git checkpoints were preserved. [Repository audit](archive/REPOSITORY_MIGRATION.md)

The renamed preparation tool compiled once and published `tmp/arbix-dashboard/build-9XXaiT`. The independent verification command passed checkout identity, receipt and asset checks. The previous account viewer received Enter in its original console, and both processes, port 5173 and the SQLite checkout guard were released before preparation. The active-source and Production import checks retained the retired launch rejections and found no retired venue runtime. [Canonical commands](CENTRAL_APPLICATION_RUNBOOK.md#prepare-and-launch)

From the Development checkout root, prepare after the previous launcher closes. Use the second command to verify the already prepared bundle.

```powershell
pnpm --config.verify-deps-before-run=false --filter @arbix/market-engine exec node --import tsx src/api/prepare-dashboard.ts
pnpm --config.verify-deps-before-run=false --filter @arbix/market-engine exec node --import tsx src/api/prepare-dashboard.ts --verify
```

For account-only review, set both paper profiles, both automation flags, live trading and public market intelligence to `0` per the account runbook. Launch with `.\scripts\Start-Arbix.ps1 -BinanceAccountReadOnly` and enter the existing credential only at the masked local prompts. [Account-only flags](BINANCE_READ_ONLY_ACCOUNT.md#prepare-a-credential-locally)

## Binance read-only account connectivity

The 2026-12-23 account-only Development verification used the existing read-only key and confirmed four fresh loopback HTTP 200 responses. Spot account-default, BTCUSDT and ETHUSDT maker/taker rates were 0.10% each. Both Spot symbols returned zero special and tax rates and a conditional BNB standard-fee multiplier of 0.75. BTCUSDT Futures maker/taker were 0.02% / 0.05% and 12 leverage tiers were verified. No notional adjustment coefficient was returned. These were account responses with a 60-second freshness window. No balance values or authentication material were logged. [Timestamps and acceptance](TESTING_AND_ACCEPTANCE.md#fresh-binance-commission-and-btcusdt-futures-bracket-verification)

The account-only viewer last served `build-9XXaiT` at `http://127.0.0.1:5173/`. The served HTML, JavaScript and CSS matched the verified files by SHA-256. Three retired routes returned HTTP 404. On 2026-12-23, independent refreshes returned local HTTP 200 and fresh Spot at 10:56:51.285 UTC and USDⓈ-M at 10:57:10.253 UTC. Each qualified for the 60-second snapshot window and exposed verified available-USDT fields. Spot account-default commission and BTCUSDT Futures leverage brackets were available. Binance returned upstream HTTP 401 and `-2015` for the separate BTCUSDT Futures commission lookup, so that field was unavailable on this launch. The earlier successful Futures fee receipt remains historical evidence. [Current verification](TESTING_AND_ACCEPTANCE.md#renamed-bundle-and-account-only-launch-verification) · [Sanitized receipt](../tmp/canonical-binance-account-verification/receipt.json)

The account-only viewer has no paper ledger, paper session or Settings policy writer. The admission path still compares each changed allocation to its fresh server-owned Binance balance. Earlier regressions verified the rejection and isolation from simulated balances. No Settings mutation was attempted during the account reads. The USD 50 paper hard cap applies. Live remains build-locked.

The commission diagnosis confirmed that `GET /fapi/v1/commissionRate` for BTCUSDT was denied upstream before response normalization. The read-only gate, Futures wallet and signed BTCUSDT brackets had passed. The commission and bracket requests use the same signer, key, symbol and host. Binance `-2015` leaves key, IP and action permission as possible causes. No new authenticated request ran, and the cached Spot view retained the earlier successful account-default read until normal expiry. Futures commission remains unavailable. [Diagnosis](TESTING_AND_ACCEPTANCE.md#futures-commission-access-diagnosis)

The Futures fee fallback is implemented and offline-verified on the uncommitted Development tree at base `547b74e`. Priority is fresh same-contract account commission, a sourced operator estimate, then the explicitly enabled versioned Binance standard estimate of 0.02% maker and 0.05% taker. Sizing, admission, ranking, replay and paper accounting price both legs as taker and keep funding separate. Open positions pin the rate for recovery and exits. Existing positions use their stored rate. New entries need a reviewed plan matching the modeled taker rate. Missing fee evidence blocks admission. Automated paper sessions have no access to the account reader and can use only approved, explicit estimates. No build, restart or authenticated verification was performed in this batch. [Fee configuration](FUTURES_PAPER_RUNBOOK.md#futures-paper-and-replay-fees) · [Checks and limits](TESTING_AND_ACCEPTANCE.md#futures-fee-fallback)

**Next operator action.** Keep the existing key read-only. For a later approved Futures paper or replay run, explicitly review and configure the fee source and review the matching plan and replay basis. Use the canonical build preparation only when a new preview or supervised validation is approved. If actual account commission is needed, follow the documented Binance Support procedure. [Plan and fee setup](FUTURES_PAPER_RUNBOOK.md#configuration) · [Account procedure](BINANCE_READ_ONLY_ACCOUNT.md#btcusdt-futures-commission-denied-with--2015)

## Unified dashboard and operator paper policy

The earlier operator workspace preview used `build-Gh3fTZ` on `http://127.0.0.1:5173/`. Chromium followed all 11 routes through one shell and captured Home, Spot, Futures and Settings. Home uses one combined summary and animated recorded or explicitly tagged demo equity. The product workspaces isolate positions, receipts, booked performance and retained equity. Shadow remained idle and the preview opened no paper ledger. [Browser evidence](../tmp/operator-workspaces-verification/browser-receipt.json) · [Verification](TESTING_AND_ACCEPTANCE.md#unified-dashboard-and-operator-paper-policy)

Standard Development paper profiles can save validated, revisioned entry caps on existing SQLite storage while stopped, flat and reconciled. Settings enforce separate paper caps, allow and block lists, a UTC monthly loss lock, session limits, product entry permissions, leverage, exposure, stressed risk, strategy, news and book age. External notifications and historical period-specific unrealized P&L remain unavailable. The historical evidence stays separate. [Operator procedure](TRADING_SESSION_RUNBOOK.md#development-operator-paper-policy)

**Settings verification follow-up.** For a separately approved settings exercise, close the preview with Enter in its original launcher, use a fresh isolated Development paper ledger with automation off, and verify blocked policy edits during a session. Keep Stage 2 blocked until independent strategy evidence qualifies.

## Unified trading intelligence

The Development source now adds directional decision context, confirmed SMC zones and dealing ranges, a depth-based target/stop scenario with fee provenance, and public USDⓈ-M mark, funding and open-interest context. Positions can show tightening, nearer-target and structural exit reviews against fresh same-instrument evidence. The existing paper strategy and ledger still own continuation and durable SL/TP. The advisory path grants no execution eligibility. [Architecture](architecture.md#unified-trading-intelligence) · [Verification](TESTING_AND_ACCEPTANCE.md#unified-trading-intelligence-and-breakout-comparison)

Global Crypto & Technology Intelligence can use 30 selectable source profiles. Four documented RSS sources and an operator-reviewed inbox share the existing News actions. A bounded check accepted Federal Reserve, AWS and NVIDIA feeds. SEC was unavailable. No current in-scope event or market reaction was observed in that check. Binance announcements and public statements use reviewed original-source receipts. [Operator setup](RESEARCH_WORKSPACE.md#global-crypto--technology-intelligence)

**Independent evidence.** The 2026-08-01 BTC/USDT depth replay yielded one close at −0.050176253534 USDT for breakout v1 and v2, and one identical modeled loss for SMC v1 in its own run. The other four families closed zero trades. The previously observed BTC shadow tape gave both breakout versions two closes at +0.406077034513 USDT. The v1 diagnostic retains one open position. The v2 diagnostic did not enter it. This adds no reviewed paper closes and provides no evidence of v2 improvement. Existing validation index, tapes and guarded ledgers were kept intact. [Saved comparison](../tmp/unified-intelligence-20261223/BTCUSDT-2026-08-01-breakout-comparison.json)

**Research next action.** Keep Stage 2 blocked. Review the report and select a fresh independent held-out window and a separately authorized bounded forward shadow comparison before changing any strategy version. No strategy version was promoted. [Operator procedure](RESEARCH_WORKSPACE.md#compare-experimental-breakout-with-the-baseline)

**Current product.** Binance Spot and USDⓈ-M Futures with unified opt-in paper sessions. Task 4 has a browser-verified terminal and verified Windows release candidate. Live trading remains locked. Supervised paper operation, validated strategy performance and Production acceptance remain pending. [Project master](PROJECT_MASTER.md) · [Roadmap](DEVELOPMENT_ROADMAP.md#binance-product-roadmap)

**Task 4 baseline `c0b6c18`.** Home groups equity, activity, opportunities and risk. Portfolio history and activity in fixture mode come from a separate demo projection. The existing terminal read channel carries authoritative paper figures when ledgers are configured. Markets reloads an updated reviewed local catalogue without restarting and discards obsolete research frames. Binance signed execution REST, account quantities and explicit protection repair have mock evidence. Credential resolution for execution, live account event streams and authenticated execution integration remain unimplemented.

**Prior read-only shadow verification.** Chromium verified the same saved BTC breakout v1, BTC SMC v1 and XRP SMC v1 positions on Strategies, Home and Positions using `build-nHx3mi`. Position fees and completed net matched the reconciliation. The SHADOW, Archived forward shadow and DEMO labels identified the separate views. The previous launcher closed cleanly without a paper ledger before the new preview launch. The completed 15-minute session remains preserved with 42 saves from 48 attempts. [Preview evidence](TESTING_AND_ACCEPTANCE.md#read-only-shadow-preview-browser-verification)

## Latest acceptance

**Guarded research preparation on `dff3832` plus local changes.** The dedicated Development profile uses the existing Spot executor and a separately identified SQLite ledger. The authorized scope is BTC/USDT breakout v1 at 1m. Each manual session requires 1–4 minutes and 1–3 entries. The first trial controls default to three minutes and one entry. The preflight fetches public Binance rules, turnover and depth before the feed opens. Guarded cases preserve fills, actual simulated fee debits, protection and settlement. Export them for independent review after the launcher closes. The app grants no review or approval credit automatically. [Acceptance evidence](TESTING_AND_ACCEPTANCE.md#isolated-guarded-btc-spot-paper-research)

**Stage 1 presentation correction verified.** Home originally rendered a diagnostic BUY direction for an abstention with null entry and protection levels. The new bundle shows **No active setup** after expiry with no BUY, SELL, entry, SL or TP values. Expired research decisions show **Abstain** on Home and Strategies. Chromium observed both an already stale row and fresh BUY/SELL rows expiring while the last fixture response retained its original values. [Browser evidence](TESTING_AND_ACCEPTANCE.md#canonical-dashboard-expiry-browser-verification)

**Independent holdout.** The new index at `tmp/guarded-spot-holdout-20261223/validation-index.json` retains 13 historical windows and eight shadow reports. The additional predeclared September BTC window added no breakout closes. BTC breakout remains 1 of 10 held-out closes at +0.162378756999 USDT and 0 of 5 reviewed forward paper closes. The September SMC close lost 0.045109931763 USDT. No previous tape, approval or approved ledger was changed. [Research procedure](TRADING_SESSION_RUNBOOK.md#supervised-btc-guarded-paper-research)

**Latest strategy evidence on `a378c38` plus local changes.** The operator's 30-minute research session saved 93 of 93 attempts. Replaying the original tapes yielded four breakout closes (+0.421433140213 USDT), three SMC closes (−0.211082841878 USDT), and three open simulations (SOL breakout, SOL SMC and XRP SMC). The earlier BTC breakout position closed in the operator session. All original tapes are preserved byte-for-byte. The new local validation index includes all 12 historical windows and eight shadow reports. Four predeclared October windows added 54 held-out bars per instrument across BTC, ETH, SOL and XRP. No breakout close was added. [Acceptance evidence](TESTING_AND_ACCEPTANCE.md#operator-shadow-evidence-review-and-independent-holdout-extension)

**Projection correction.** Open position fees cover the active trade, and closed net uses the exact completed-trade total before display rounding. These changes and the separate current, archived and demo labels are present in the verified preview bundle. [Reconciliation evidence](TESTING_AND_ACCEPTANCE.md#shadow-research-reconciliation-audit) · [Browser verification](TESTING_AND_ACCEPTANCE.md#read-only-shadow-preview-browser-verification)

**Review and catalogue.** Seven individually reviewable cases, source receipts, replay reports and the combined index are in `tmp/shadow-evidence-review-20261223`. Shadow review decisions are supporting-only or rejected, recorded against the observed case and evidence digest. None of these snapshot-mode closes meets the guarded reviewed-paper evidence requirements. The running dashboard used a fixture catalogue. A new Binance public REST snapshot showed BTC and ETH eligible under the regular fee estimate through 2026-12-22 21:25:35.169 UTC. SOL and XRP remain blocked by missing guarded fee profiles and the execution resource scope. Refresh the bounded catalogue for the next supervised launch. [Review and refresh commands](RESEARCH_WORKSPACE.md#review-individual-shadow-closes-and-refresh-eligibility)

**Stage 1 PASS on Development base `91ad170`.** The operator reported that the dashboard worked after manually starting ETH/USDT Spot observation. Spot automation was off and USDⓈ-M used public Markets detail only. The 60-second timer reached SAFE_TO_EXIT after 61.900 s as sampled. Later samples showed fresh live depth, 90 five-minute candles, ready indicators and ready SMC for both markets. Six advisory strategies per product abstained. Available memory stayed at or above 1.872 GiB and sampled host CPU peaked at 54.9%. [Acceptance evidence](TESTING_AND_ACCEPTANCE.md#stage-1-supervised-ethusdt-observation-on-2026-12-23-local-time)

**Closed and reconciled.** Build `build-6KdQsO` was reused. Enter closed the launcher with code 0. Port 5173 and writer markers released. The Spot ledger is flat and stopped with 20 USDT, zero submissions, no reservations and zero fees or settled P&L. The parked Futures ledger remains byte-identical with 20 USDT. Preserve `tmp/session-validation-cV76cl` and `tmp/stage1-observation-20261223-eth`.

**Stage 2 remains blocked on Development base `91ad170`.** Stage 2 was authorized, then redirected to research after the operator confirmed no approved Spot strategy file exists. The guarded session was never launched. Keep Spot automation off, Futures execution disabled and both reconciled ledgers intact. [Operator runbook](TRADING_SESSION_RUNBOOK.md#stage-2-spot-strategy-evidence)

**ETH/USDT research pilot.** The isolated CLI evaluated all six v1 rules with 480 consecutive Binance 1m closed candles and 144 held-out evaluations per rule. There was no historical depth and zero modeled held-out trades. Five subsequent fresh public depth receipts supported two SMC BUY setups and one open shadow entry for 0.0135 ETH at 1474.4422 USDT with an estimated 0.0199049697 USDT entry fee. There were zero closed shadow trades. The other five strategies abstained. The simulator opened no application, trading account or SQLite ledger. [Evidence](TESTING_AND_ACCEPTANCE.md#ethusdt-isolated-shadow-research-on-2026-12-23-local-time)

**Depth-backed evidence and resumed shadow.** All six unchanged v1 strategies ran on depth-backed ETH/USDT and BTC/USDT held-out data, 54 held-out bars per instrument. ETH breakout closed one trade at −0.130415395793 USDT and SMC closed four at −0.195544772579 USDT. BTC breakout closed one at +0.162378756999 USDT and SMC closed three at −0.222058558967 USDT. The original ETH SMC shadow entry closed once at 1478.286381 USDT using later recorded depth, net +0.012034607657 USDT after estimated fees, drawdown 0.0364046697 USDT. All other rules had zero closes. The shadow checkpoint and its original receipts remain in `tmp/ethusdt-shadow-research-20261223`. The two historical tapes and reports are in `tmp/binance-depth-research-20261223`. [Evidence](TESTING_AND_ACCEPTANCE.md#depth-backed-strategy-research-and-development-cleanup)

**Development migration.** The active source and launcher use the Binance terminal. Binance rules, pricing, portfolio controls, SQLite migrations and writer recovery were retained. Existing ledgers and the separate release were preserved. Verify the bundle against the checkout before the next approved launch. [Historical source checkpoint](archive/README.md#source-checkpoint) · [Dashboard verification](CENTRAL_APPLICATION_RUNBOOK.md#prepare-and-launch)

**Multi-instrument validation on `aa4fef2`.** The saved index completed all eight predeclared historical windows across BTC, ETH, SOL and XRP Spot and all five shadow sessions, four new and one carried forward. All six v1 rules ran in each scope. The 22 historical closes belonged to breakout and SMC. BTC, SOL and XRP breakout each had one net-positive close. SMC was negative on aggregate within every historical instrument scope. The four new shadow sessions produced no fills or open positions. The earlier positive ETH SMC shadow close remains the sole forward close. [Acceptance evidence](TESTING_AND_ACCEPTANCE.md#multi-instrument-strategy-validation)

**Operator shadow workflow.** Strategies and Backtesting now share manual Start and Stop for a dedicated Development profile. Default scope is BTC, SOL and XRP with breakout selected in the results. Every observation also evaluates the other five v1 rules. Recorded tapes resume only after a fresh operator Start. Simulated closed net, sampled drawdown and review status stay separate from trading admission. Nine focused engine cases, two dashboard cases and both typechecks passed. No new market sample or order was submitted. [Operator procedure](RESEARCH_WORKSPACE.md#run-and-resume-shadow-research-from-the-dashboard)

**Supervised capture and monitored restore.** The prior four-minute run reported 12/12 saved attempts. Its BTC breakout simulation remained open at 0.00043 BTC entered at 45,578.679503 USDT. Offline restore returned the same entry and overlays with the original tape checksum unchanged. The final recorded bid was 45,554.56 USDT. Full-depth estimated net if liquidated at that snapshot was −0.055429340978 USDT, and closed net was zero. A new dashboard session can observe for 1–30 minutes with conservative metadata rechecks. [Evidence](TESTING_AND_ACCEPTANCE.md#shadow-position-monitoring-and-validation-progress)

**Shadow research follow-up.** Retain all three tapes. BTC breakout reached its holding limit on the final book and awaits later executable depth under the existing rules. A separately approved continuation must reopen the same tapes under the interactive shadow profile. BTC, SOL and XRP breakout still have 1 of 10 held-out closes and 0 of 5 independently reviewed forward paper closes. No strategy approval exists. [Read-only preview commands](CENTRAL_APPLICATION_RUNBOOK.md#preview-saved-shadow-research)

<details>
<summary>Earlier Stage 1 preparation</summary>

**Supervised paper Stage 1 preparation on base `91ad170`.** The Development ETH/USDT observation bundle is `tmp/binance-stage1-inputs-20261223-eth`. Seven sequential unsigned Binance REST requests returned HTTP 200. Both instruments were TRADING. The bundle has reviewed public rule evidence, documented fee estimates, actual funding data, a scoped observation plan and ArbiX-validated Spot fee, research and catalogue files. Both catalogue rows deny execution enrollment. The saved catalogue expires at 2026-12-22 19:08:52 UTC, so refresh if stale after approval. [Supervised paper procedure](TRADING_SESSION_RUNBOOK.md#bounded-supervised-paper-validation)

**Launch remains pending.** The current applicable Futures margin bracket was unavailable. Public USDⓈ-M observation in Markets can accompany a separately approved Spot-only paper profile, with both automation flags off. This does not verify Futures paper-runtime startup. The Futures manifest stays absent and the 20 USDT Futures ledger remains parked. Reuse the untouched Development ledgers at `tmp/session-validation-cV76cl` and verified dashboard `build-6KdQsO`. No application, WebSocket session or orders ran. Wait for operator launch approval and explicit Dashboard Start. Stage 2 still requires separate approval after Stage 1 acceptance. [Earlier preparation evidence](TESTING_AND_ACCEPTANCE.md#supervised-binance-paper-acceptance)

</details>

**Later acceptance.** Verify a populated isolated backup, restore and rollback. Private event reconciliation, scoped credential handling and exchange-side protection remain separately gated.
