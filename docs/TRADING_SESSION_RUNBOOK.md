# Unified trading session

## rc.24 selectable Experimental Paper exits

From the standalone release directory in PowerShell, run ` .\Start-Arbix.ps1 -ExperimentalPaper -RewardRisk 1.0 -ExitModel ATR`. Confirm Experimental Paper Trading, ATR and STOPPED on Home. Start manually only after checking loss headroom, terms and resources. Live is locked. New profile directories have independent 100 USDT simulated wallets, 5/5/10 loss limits and the 200 USDT cap. Never use a profile change to evade a loss lock or abandon a position.

- Structural keeps structural TP/SL and strategy exits.
- ATR fixes TP at three closed-frame ATR and SL at 1.5 ATR capped by the strategy envelope at admission. Partial TP and cost-aware breakeven remain enabled.
- ATR-Signal adds the strategy's own continuation exit.
- ATR-Trail allows the existing validated trailing protection. All variants retain protective structure exits, news veto, loss, holding, recovery and operator controls.

Append `-StrategyExits @{'smc'='Structural';'momentum'='ATR-Signal'}` for overrides. Slots in the state directory suffix are breakout, mean-reversion, smc, momentum and trend-following, using s/a/i/t respectively for Structural/ATR/ATR-Signal/ATR-Trail. The all-ATR example uses state/experimental-paper-1.0-aaaaa. Use the identical options to reopen, back up or recover that cohort. Omitting ExitModel reopens the legacy Experimental Paper profile with its original controls. A reviewed futures-research.json belongs inside the selected profile. Missing or expired reviews park Futures. No production approval follows from research settlements.


In updated Development, **Pause New Entries** blocks Spot and Futures entries for the current running paper session. Existing positions stay under SL/TP, normal strategy management and connectivity recovery. The session timer and safety guards continue. **Resume New Entries** is available once the running session has healthy market and risk evidence. Use **Stop & Drain** when you intend to settle and stop. Confirm it when positions are open. Standalone rc.11 calls that drain action **Stop New Entries** and has no separate entry pause.

## Continuous guarded paper research

In rc.16, choose **Reconnect & Resume Monitoring** for retained Spot inventory. **Review Residual & Continue Analysis** resumes screening with entry admission blocked. **Quarantine Residual & Start Spot Paper** separately authorizes unrelated Spot paper entries after the simulator reconciles the retained inventory and fresh market and portfolio checks pass. The full marked residual is reserved as downside and continues counting as open exposure. A stopped, healthy, flat Futures ledger is required and stays stopped. Either choice keeps the original protective exit active. Only a legal executable paper sell may settle the position. Review its receipt and P&L before any normal recovery reset. [Release procedure](PRODUCTION_RELEASE_RUNBOOK.md#rc16-guarded-spot-residual-quarantine)

In the working source dashboard, **Position management minutes** is optional on the **Start Research Session** form. Leave it blank for existing immediate drain behavior, or enter a whole number from 1 to 15 with an entry deadline or count. Home shows **ENTRY SESSION** until the first cutoff, then **POSITION MANAGEMENT** while positions remain. The second deadline starts a guarded drain that attempts a full legal exit only with fresh executable depth, current rules and applicable funding. Insufficient evidence within the 60-second drain window leaves **RECOVERY REQUIRED** with the same exposure. Durable SL/TP, continuation, holding and loss limits still apply. In **Settings**, the default combined open cap is 10 and the shared entry cooldown is five seconds. Adjust the cap and cooldown only while stopped and flat.

Open paper positions retain protection during a transient public-data failure. Spot can use fresh bounded public REST bids while WebSocket depth is unavailable. An active session blocks entries until synchronized data and current risk checks pass. After an interrupted launcher, **Reconnect & Resume Monitoring** opens the retained instruments for protection only, with the saved SL/TP and pending exits. Existing hard risk and holding-time limits continue to apply. New entries and latch reset remain blocked while exposure is retained. **Reconcile and Drain** and **Stop & Drain** with exposure require separate confirmation to settle at current executable prices. **Emergency Stop** halts monitoring and retains exposure. Keep the launcher open and check last fresh observation, retries and fallback status. [Release procedure](PRODUCTION_RELEASE_RUNBOOK.md#standalone-continuous-guarded-research)

Use a separate Development directory per cohort or the isolated research state in standalone rc.5. This profile opens `continuous-research-spot.sqlite` and `continuous-research-futures.sqlite` with the existing guarded schemas and 20 simulated USDT each. Start remains manual. The shared USD 50 cap, existing loss guards and resource Stop apply. Research may take simulated positions from eligible technical setups without strategy approval. The fills remain research evidence and require independent review. The approved-paper profile and the earlier bounded research profiles retain their own requirements. [Standalone launch and backup](PRODUCTION_RELEASE_RUNBOOK.md#standalone-continuous-guarded-research)

From a clean PowerShell at the Development checkout, use the following settings. The 20 USDT Futures wallet is parked if there is no applicable reviewed contract. The example selects Binance regular published Spot and Futures rates as paper estimates. Continuous guarded Spot applies the estimate to ordinary qualifying USDT Spot pairs and excludes known exceptional categories. Use the fee configuration's explicit exclusion or a reviewed symbol-specific rate when the regular estimate is inapplicable. [Fee scope](SPOT_FEE_CONFIGURATION.md)

```powershell
$dir = Join-Path $PWD.Path 'tmp\continuous-guarded-first'
New-Item -ItemType Directory -Path $dir -Force | Out-Null
$env:ARBIX_CONTINUOUS_RESEARCH_DIR = $dir
$env:ARBIX_CONTINUOUS_PAPER = '0'
$env:ARBIX_SPOT_FEES = 'standard-estimate'
$env:ARBIX_FUTURES_FEES = 'standard-estimate'
$env:ARBIX_BINANCE_ACCOUNT_READ_ONLY = '0'
$env:ARBIX_LIVE_TRADING = '0'
$env:MAX_SAFETY_CAPITAL_LIMIT = '50'
pnpm --config.verify-deps-before-run=false --filter @arbix/market-engine exec node --import tsx src/api/prepare-dashboard.ts --verify
if ($LASTEXITCODE -ne 0) { throw 'Prepare the changed dashboard once, then verify and launch.' }
.\scripts\Start-Arbix.ps1
```

If bundle verification reports stale or missing assets, run its command once without `--verify`, then verify. Recheck available RAM before launch. Leave room above the 1.5 GiB runtime Stop threshold. Open [Home](http://127.0.0.1:5173/) and confirm **Continuous guarded research**, **STOPPED**, and the two 20 USDT simulated wallets. For first supervision select **30 minutes** and **2 max entries**, then select **Start Research Session** once. The longer selections and **Manual Stop** are also supported within saved operator caps. If both products lack an admissible instrument, preflight keeps the session stopped. An abstention is a valid outcome. Verify the decision, fill, fee, funding and close evidence in the existing terminal. Use **Stop & Drain** and wait for **SAFE TO EXIT** before pressing Enter. Keep the same directory and reviewed terms for reduce-only recovery. Sample host RAM, CPU and engine RSS from Home during the trial. The runtime retains the same 1.5 GiB RAM threshold and sustained 85% CPU threshold.

For Futures, place `futures-research.json` inside the directory with `version: 1`, `plans: []`, an explicit `guardedMaxFundingRate`, and up to 24 current, reviewed contract `terms` records in the existing format. Each contract needs applicable margin, leverage, funding cadence and a selected fee source. The runtime independently checks public rules, capital, freshness, executable depth and NORMAL 1× sizing. A revoked or expired bracket cannot be refreshed with unsigned data. Flat Futures can park without changing the Spot wallet. Unresolved exposure requires recovery. [Futures terms](FUTURES_PAPER_RUNBOOK.md#configuration)

The Development `structure-activity-v2` policy uses this same reviewed contract file for independent LONG and SHORT paper entries. Higher leverage still needs an applicable directional review and the existing policy checks. Spot downside is inventory-only. An invalidated setup requires independent closed-candle confirmation before entering again. A fresh ranked candidate must pass structural, fee, funding and executable-depth rechecks before entry. Review the held-out result before an operator approves a standalone package. [Current handoff](CURRENT_HANDOFF.md#independent-entry-reconfirmation-and-futures-review)

During a Spot freshness interruption, Home shows a market-data recovery message and entry admission stays closed. The runtime uses up to 40 seconds for recovery. It may try one eligible replacement scope with up to 30 seconds to synchronize if the Spot ledger is flat. A normal shortlist rotation also waits for synchronized data. When a position is open, its subscription takes priority and its protection remains durable. Exhausted recovery with unresolved exposure requires explicit reconciliation. If flat and no replacement is eligible, the session drains to a safe exit. The original session timer and resource limits apply during degradation. Capture the timestamped launcher lines for WebSocket state, depth sequence, REST and candle errors and the Home state. Never reset a recovery latch to obtain a fresh trial.

A continuous preflight with no exposure may take up to 60 seconds to allow the existing socket retry. A flat timeout can return to safe exit after teardown. An existing latch remains until explicit operator reconciliation and reset. The same-origin `GET /api/terminal/admission-journal` shows up to 32 recent deduplicated outcomes with evaluated size, depth, fee and risk details. The journal is evidence; the fill ledger supplies execution and settled P&L.

The session acquires default public publisher feeds after explicit Start. To select configured sources and instrument mappings, provide a local `ARBIX_RESEARCH_CONFIG` with `version: 1`, `allowRemoteNews: true` and either `globalNews` or `newsSources`. First-party feeds use HTTPS, bounded reads and source diagnostics. Sources without a confirmed feed use the configured local reviewed-receipt inbox. Do not include credentials. The News page shows the publisher, availability, measured reaction windows and relevant decisions. Volume is unavailable when the preceding comparison window is incomplete. [Source registry and configuration](RESEARCH_WORKSPACE.md)

The experimental primary setup uses 15m with at least one closed higher-timeframe frame. A single opposing higher timeframe does not veto admission. Technical evidence, the executable book, isolated fees and size, protection, news risk and portfolio admission still decide whether each proposed trade can execute. The existing 1m approval evidence remains scoped separately from these 15m research records. Retain the ledgers and the checksummed `catalogue` receipts for independent review. [Verification](TESTING_AND_ACCEPTANCE.md#continuous-guarded-research-and-trading-intelligence)

After graceful shutdown, export the Spot evidence from the engine checkout using the actual position ID shown in its paper journal. The command reconciles the guarded ledger and verifies the public receipt hash.

```powershell
$positionId = 1  # Replace with the actual Spot position ID.
pnpm --config.verify-deps-before-run=false --filter @arbix/market-engine exec node --import tsx src/research/guarded-spot-evidence-cli.ts $dir $positionId --continuous
```

## Continuous approved paper

This Development-only mode refreshes public Binance market evidence after manual Start. It uses separately approved paper strategies, the ordinary paper ledger schemas and the existing combined USD 50 exposure cap. The experimental guarded research profile retains its own ledger identities and short-session limits. Keep the account reader and live trading off in this shell.

### Inputs and launch

Review the Spot strategy approvals and scoped fees before opting in. The standard Spot fee estimate covers only BTCUSDT and ETHUSDT. Other eligible pairs need explicit symbol-specific fee records. The Spot runtime selects up to two approved, funded pairs for the session using the current book touch, venue rules, estimated fees and the existing loss ceiling. An optional `ARBIX_MARKET_SYMBOLS` allowlist and the operator Settings narrow selection. Final sizing and execution still use synchronized Spot depth. [Spot configuration](../README.md#binance-spot-paper-profile) · [Strategy approvals](RESEARCH_WORKSPACE.md#paper-review-boundary)

From a clean PowerShell at the Development checkout, use an isolated directory containing the separately reviewed `research.json` and `spot-fees.json`. Verify the canonical bundle and prepare it once if needed. Use the Spot-only example when the reviewed Futures inputs are unavailable.

```powershell
$dir = (Resolve-Path '.\tmp\continuous-paper-reviewed').Path
$env:ARBIX_CONTINUOUS_PAPER = '1'
$env:ARBIX_RESEARCH_CONFIG = (Resolve-Path (Join-Path $dir 'research.json')).Path
$env:ARBIX_SPOT_FEES = Get-Content -Raw -LiteralPath (Join-Path $dir 'spot-fees.json')
$env:ARBIX_SPOT_PAPER = '1'
$env:ARBIX_SPOT_PAPER_AUTOMATION = '1'
$env:ARBIX_SPOT_PAPER_DB = Join-Path $dir 'continuous-spot.sqlite'
$env:ARBIX_SPOT_PAPER_BUDGET = '20'
$env:ARBIX_FUTURES_PAPER = '0'
$env:ARBIX_FUTURES_PAPER_AUTOMATION = '0'
$env:ARBIX_BINANCE_ACCOUNT_READ_ONLY = '0'
$env:ARBIX_LIVE_TRADING = '0'
$env:MAX_SAFETY_CAPITAL_LIMIT = '50'
pnpm --config.verify-deps-before-run=false --filter @arbix/market-engine exec node --import tsx src/api/prepare-dashboard.ts --verify
if ($LASTEXITCODE -ne 0) { throw 'Prepare and verify the changed dashboard before launching.' }
.\scripts\Start-Arbix.ps1
```

For a reviewed combined run, set both Futures flags to `1` before the launcher. Set `ARBIX_FUTURES_PAPER_DB` to `Join-Path $dir 'continuous-futures.sqlite'`, `ARBIX_FUTURES_PAPER_BUDGET` to `20`, and `ARBIX_FUTURES_PAPER_MANIFEST` to the reviewed Futures manifest path. Set `ARBIX_FUTURES_FEES` to the approved source, such as the documented `standard-estimate`. Futures needs instrument-specific reviewed margin and funding cadence plus positive backtest, out-of-sample and paper evidence for its strategy plan. The public refresh cannot issue private evidence or approve a plan. An unavailable healthy, flat Futures product stays parked. A retained or latched Futures ledger still requires reconciliation, and parking never transfers its capital to Spot. [Futures terms and fees](FUTURES_PAPER_RUNBOOK.md#configuration)

### Operate and reconcile

Open [Home](http://127.0.0.1:5173/), confirm **Continuous approved paper** and **STOPPED**, and select **30**, **60**, **120 minutes**, or **Manual Stop**. Leave **Max entries** blank for no fixed count when there is no saved cap. Saved operator caps still apply. Confirm the intended wallets, then click **Start Session** once. If no product has current approvals and admissible funding, the session stays stopped. Use **Stop & Drain**, wait for **SAFE TO EXIT**, and press Enter in the original PowerShell window. If the session reports **RECOVERY REQUIRED**, preserve the same ledger and use reduce-only recovery before any further entries.

The active session refreshes public rules, liquidity and capital evidence approximately every four minutes. Public data expires after five minutes. Each product refreshes independently and retains valid last-good evidence until expiry. The screen walks eligible catalogue pages with one detailed 1m/5m analysis per tick and prioritizes open positions. Spot's bounded subscriptions stay fixed for the session. Futures rotates among approved, capital-compatible plans and deduplicates re-entry by confirmed signal. The host guards remain 1.5 GiB available RAM and sustained CPU above 85% for ten seconds. Use a supervised **30-minute** run with a small entry limit for first acceptance. [Acceptance evidence](TESTING_AND_ACCEPTANCE.md#continuous-approved-paper-runtime)

## Integrated guarded Spot and Futures research

This Development-only profile requires a dedicated input directory and explicit manual Start. It opens `integrated-spot.sqlite` and `integrated-futures.sqlite` with independent schema identities and 20 simulated USDT each. The USD 50 combined exposure cap, lower operator limits, fee-inclusive reservations, SL/TP and recovery all apply. The initial scope enrolls one supported Spot USDT pair and one USDⓈ-M USDT perpetual, with Futures at NORMAL and 1×. The two products share a maximum of **one entry** and at most **three minutes** of admission. After the entry limit or deadline, the existing drain manages remaining exposure. Spot SELL is an inventory exit. Neither ledger creates strategy approval or live authorization.

### Review inputs before launching

1. Confirm the original launcher has closed and the host has stable headroom above 1.5 GiB. The previous XAUTUSDT observation reached the RAM threshold. Check Windows Task Manager and use **Read resource usage** on Home for an on-demand host and engine sample after launch. Use the browser task manager for the ArbiX tab's memory footprint, with browser overhead understood as shared. The API does not report browser RAM. Use Stop & Drain for sustained CPU above 85% for ten seconds, available RAM below 1.5 GiB, or noticeable PC lag. The runtime uses the existing session cadence for RAM and CPU guards.
2. In a new Development folder, refresh the public Futures capital shortlist and select a liquid contract that fits fee-inclusive 1× sizing under a 20 USDT budget. For XAUTUSDT or any alternative, use a fresh source for the specific contract's margin tier and funding cadence. Confirm the tier covers the modeled notional and review its applicability to the paper calculation. Keep account inspection separate and close the viewer. Prior account observations and published standard fee estimates have different provenance. [Capital shortlist and account review](FUTURES_PAPER_RUNBOOK.md#refresh-a-capital-screened-observation) · [Fee provenance](FUTURES_PAPER_RUNBOOK.md#futures-paper-and-replay-fees)
3. Place `catalogue.json` and `futures-research.json` in the dedicated directory. The catalogue contains fresh authoritative exchange rules, capital screening data and independently reviewed liquidity, fee and resource evidence for eligible research instruments. A raw observation export intentionally denies enrollment. The selected Futures contract must pass the existing catalogue and operator policy checks. The Futures manifest uses `version: 1`, `plans: []`, exactly one matching `terms` row with `symbol`, `source`, `observedAt`, `maxNotional`, `maintenance`, `maxLeverage` and `fundingIntervalHours`, and an explicit `guardedMaxFundingRate` decimal from zero through `0.0015`. Record the source and review date for the actual bracket and cadence. Keep the session parked when evidence is missing, stale or inapplicable. Use the same scope and files for an existing session's reduce-only recovery. [Futures terms schema](FUTURES_PAPER_RUNBOOK.md#configuration)
4. Spot uses the existing explicitly selected regular fee estimate. Select a pair covered by that configuration, initially BTC or ETH. On manual Start the runtime captures the Spot rules, depth and turnover receipt before opening product feeds and checks the remaining Futures preflight. An optional existing `ARBIX_RESEARCH_CONFIG` supplies verified local news evidence. Remote news refresh is off in this profile.

### Launch and supervise

After the inputs pass review, start in a clean PowerShell at the Development checkout. The example uses BTC and XAUT only if both pass the current checks. Run the dashboard preparation command without `--verify` once if verification reports a stale or missing bundle, then verify it again. Keep both existing ledger paths untouched.

```powershell
$dir = (Resolve-Path '.\tmp\guarded-integrated-reviewed').Path
foreach ($name in 'catalogue.json', 'futures-research.json') {
    if (-not (Test-Path -LiteralPath (Join-Path $dir $name) -PathType Leaf)) { throw "Missing reviewed input $name" }
}
if ((Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory * 1KB -lt 1.5GB) { throw 'Available RAM is below 1.5 GiB' }
pnpm --config.verify-deps-before-run=false --filter @arbix/market-engine exec node --import tsx src/api/prepare-dashboard.ts --verify
if ($LASTEXITCODE -ne 0) { throw 'Prepare the dashboard once, verify it, then run the launch steps again.' }
$env:ARBIX_GUARDED_INTEGRATED_RESEARCH_DIR = $dir
$env:ARBIX_GUARDED_RESEARCH_SPOT = 'BTC'
$env:ARBIX_GUARDED_RESEARCH_FUTURES = 'XAUT'
$env:ARBIX_FUTURES_FEES = 'standard-estimate'
$env:ARBIX_BINANCE_ACCOUNT_READ_ONLY = '0'
$env:ARBIX_LIVE_TRADING = '0'
$env:MAX_SAFETY_CAPITAL_LIMIT = '50'
.\scripts\Start-Arbix.ps1
```

Open [Home](http://127.0.0.1:5173/) and verify **Guarded research · Spot and Futures**, **STOPPED**, zero exposure, and 20 simulated USDT on each product page for a fresh trial. Check the reviewed Futures fee source. Enter **3** in **Session minutes** and **1** in **Max entries**. Click **Start Research Session** once. Monitor screened counts and abstentions in [Strategies](http://127.0.0.1:5173/strategies), charts in [Markets](http://127.0.0.1:5173/markets), and ledger-backed positions, fees, funding and net P&L on the [Spot](http://127.0.0.1:5173/spot), [Futures](http://127.0.0.1:5173/futures) and [Positions](http://127.0.0.1:5173/positions) pages. Breadth scans cover the reviewed catalogue incrementally. A short run only details a subset. Report zero entries if every setup abstains.

Use the normal timer or **Stop & Drain**, wait for **SAFE TO EXIT**, then press Enter in the original terminal. If recovery is required, preserve both files and any reserves, then follow the existing reduce-only reconciliation procedure. Reopen the same scope and files with the engine stopped to reconcile fills, fees, funding, retained exposure and net results. A funding charge only exists if a simulated position was open across a verified funding event. The integrated profile is specific to this run and should be cleared from the shell before any standard paper or account launch.

Use the canonical Development checkout and dashboard on `127.0.0.1:5173`. Both paper profiles and both automation flags default to off. The preview rejects session mutations. Live trading is build-locked and the launcher rejects `ARBIX_LIVE_TRADING=1`. [Canonical launcher](CENTRAL_APPLICATION_RUNBOOK.md)

## Prepare and start

1. Close an earlier instance through its original launcher. Verify the current dashboard bundle using the canonical runbook. Prepare it separately only if needed.
2. Configure one or both paper profiles with explicit, separate SQLite files and budgets totaling at most USD 50 or the configured lower ceiling. Keep the ledger file matched to its product schema. Use reviewed Spot fees and an isolated Futures manifest with fee, margin and funding evidence. Confirm the automation flags independently. Leave them off for observation only. [Spot configuration](../README.md#binance-spot-paper-profile) · [Futures configuration](FUTURES_PAPER_RUNBOOK.md)
3. Before opting into entries, provide a fresh eligibility snapshot using `ARBIX_BINANCE_CATALOGUE_PATH`. Configure a current instrument-scoped Spot approval or a reviewed Futures plan using a versioned `research:<strategy>@1` identifier. The executors revalidate rules, fees, book or mark freshness, loss and reserved exposure. An expired catalogue blocks new research entries. Atomically publish a reviewed replacement to the configured path and select **Reload local catalogue** in Markets. Invalid or older snapshots are refused, and successful reload clears old candidate evidence. [Research configuration](RESEARCH_WORKSPACE.md)
4. Launch with the existing script below. Verify **STOPPED**, balances, allocations and automation settings. Set **Session minutes** and **Max entries** within the limits shown in the header. Blank fields use saved operator limits when present. Click **Start Session** once. Duration starts when preflight passes. A durable IOC entry, including a partial fill, consumes one shared entry slot. Exits and rejected or empty attempts consume none.

```powershell
.\scripts\Start-Arbix.ps1
```

## Read status and stop

| State | Meaning |
| --- | --- |
| STOPPED | No active paper session. Start is manual. |
| PREFLIGHT | Product setup and synchronized data are pending. Admission remains closed. The timeout is 30 seconds. |
| RUNNING | Screening runs in a bounded batch up to once every five seconds. Each batch takes at most one rotating eligible instrument and one priority instrument. Execution requires approved enrollment, fresh evidence and the existing position and portfolio checks. |
| DRAINING | Admission closes immediately. Protections stay active as the paper runtimes try guarded exits from the correct executable side. |
| SAFE TO EXIT | Configured runtimes are stopped and flat. Press **Enter** in the original launcher and check for the confirmed API and SQLite close message. |
| RECOVERY REQUIRED | Disconnect, stalled drain, emergency stop or a persisted ledger latch requires explicit operator reconciliation. |

**Stop & Drain** initiates drain. Reaching either configured limit does the same. Allow up to 60 seconds for guarded exits. **Emergency Stop** halts and latches both profiles. A funding, depth or rules failure retains unresolved balances, reserves and protective intent. Reopen the same ledgers and original configuration, then use **Reconcile and Drain** for reduce-only recovery. Verify flat exposure and use **Reset Recovery Latch** before a new Start. A forced launcher exit can retain recovery evidence and report a nonzero exit result. [Durable recovery](SAFETY_INVARIANTS.md)

## Live execution evidence boundary

Binance request contracts use deterministic fixtures. The running application instantiates no private transport or credentials. Fixture scope covers Spot inventory with an exchange-side OCO and isolated one-way USDⓈ-M Futures with quantity-scoped reduce-only SL/TP algo orders on mark price. A triggered protective order can partially fill, expire or fail. A rejected leg or unknown outcome retains the intent and any accepted protection. Read-only reconciliation uses deterministic IDs and verified net fill quantities. Unknown exposure keeps the journal reserved. [Binance Spot OCO and order lookup](https://developers.binance.com/docs/binance-spot-api-docs/rest-api/trading-endpoints) · [Binance USDⓈ-M algo orders](https://developers.binance.com/docs/derivatives/usds-margined-futures/trade/rest-api/New-Algo-Order)

Task 4 adds percent-encoded HMAC signing through an injected vault provider and HTTP dispatcher, bounded account and trade reads, net quantity reconciliation and explicit fixture repair. The execution adapter still has no production provider or dispatcher. The separate Development account reader uses a fixed GET-only transport and checks the key's read-only permissions before fetching account data. User-data recovery, production credential resolution, exchange-side protective repair and private execution acceptance remain separately gated. [Binance account operator guide](BINANCE_READ_ONLY_ACCOUNT.md)

## Bounded supervised paper validation

### Stage 1 observation inputs

Stage 1 keeps both automation flags off. A profitable strategy, replay result or promoted instrument is unnecessary for public observation. Read conditional decisions or abstention as diagnostics. Keep the separate execution eligibility, strategy, fee, risk and capital checks for any later automation.

The prepared ETH/USDT bundle is `tmp/binance-stage1-inputs-20261223-eth`. It includes the scoped catalogue, Spot estimate and symbol configuration, Futures estimate, public funding evidence and observation plan. Its captured catalogue expires at 2026-12-22 19:08:52 UTC. After launch approval, refresh stale public evidence into a new folder using the bounded collector. The preparation scripts are local Development scratch files. Both steps preserve the original bundle and ledgers.

```powershell
$inputFolder = Join-Path $PWD.Path ('tmp\binance-stage1-refresh-' + (Get-Date -Format 'yyyyMMdd-HHmmss'))
node .\tmp\collect-binance-stage1.mjs $inputFolder
Push-Location .\apps\market-engine
try { node --import tsx ../../tmp/build-binance-stage1-inputs.mts $inputFolder } finally { Pop-Location }
```

Review the generated `observation-plan.json` before launch. It preserves the existing `tmp/session-validation-cV76cl` ledgers, verified `build-6KdQsO`, 20 USDT per ledger and USD 50 cap. Both captured catalogue rows deliberately deny execution enrollment. Use **Markets → All** and select the exact product-qualified ETHUSDT row to inspect public candles, indicators, SMC and advisory decisions. Public detail uses `ARBIX_MARKET_INTELLIGENCE_PUBLIC=1` only for the approved observation. Launch to Home and wait for the operator’s explicit Start before opening market details.

The Futures paper runtime requires a current reviewed margin tier, notional cap and leverage limit, plus fee and funding terms. The captured funding and estimated fee inputs are available. Binance’s August 2025 tier is historical, and the generic exchange-info fields do not establish the current tier. Leave `ARBIX_FUTURES_PAPER=0` and the Futures ledger parked if the operator approves the reduced scope. Public USDⓈ-M detail can still be observed from Markets. Record Futures paper startup as **NOT OBSERVED** under that scope. The separate Futures manifest remains mandatory for acceptance of the full paired paper workflow. [Binance public margin table](https://www.binance.com/en-GB/futures/trading-rules/perpetual/leverage-margin) · [Signed Binance bracket API](https://developers.binance.com/docs/derivatives/usds-margined-futures/account/rest-api/Notional-and-Leverage-Brackets)

For the narrower approved session, set the following in Development using the selected fresh bundle. Start the launcher only after approval. Confirm the dashboard is STOPPED before entering **1** minute and **1** max entry and using manual Start.

```powershell
$env:ARBIX_LIVE_TRADING = '0'
$env:MAX_SAFETY_CAPITAL_LIMIT = '50'
$env:ARBIX_SPOT_PAPER = '1'
$env:ARBIX_FUTURES_PAPER = '0'
$env:ARBIX_SPOT_PAPER_AUTOMATION = '0'
$env:ARBIX_FUTURES_PAPER_AUTOMATION = '0'
$env:ARBIX_SPOT_PAPER_BUDGET = '20'
$env:ARBIX_SPOT_PAPER_DB = (Resolve-Path 'tmp\session-validation-cV76cl\spot.sqlite').Path
$env:ARBIX_SPOT_FEES = Get-Content -Raw -LiteralPath (Join-Path $inputFolder 'spot-fees.json')
$env:ARBIX_MARKET_SYMBOLS = (Get-Content -Raw -LiteralPath (Join-Path $inputFolder 'spot-base-symbol.txt')).Trim()
$env:ARBIX_BINANCE_CATALOGUE_PATH = (Resolve-Path (Join-Path $inputFolder 'catalogue.json')).Path
$env:ARBIX_RESEARCH_CONFIG = (Resolve-Path (Join-Path $inputFolder 'research.json')).Path
$env:ARBIX_MARKET_INTELLIGENCE_PUBLIC = '1'
Remove-Item Env:ARBIX_READ_ONLY_PREVIEW -ErrorAction SilentlyContinue
.\scripts\Start-Arbix.ps1
```

### Stage 2 Spot strategy evidence

Leave approved Stage 2 closed until an approved v1 strategy exists for Binance Spot ETH/USDT at 1m. The same strategy must have at least 10 reviewed held-out and five reviewed paper trades with separately positive aggregate net results. Verify the review reference, expiry and fresh execution-eligible catalogue before enabling approved Spot automation. Keep Futures execution and automation off for this ETH/USDT trial. BTC guarded research requires its own profile and explicit Start. Its evidence stays BTC-scoped. [Research procedure](#supervised-btc-guarded-paper-research)

### Supervised BTC guarded paper research

In a clean Development PowerShell after the verified bundle is prepared and port 5173 is clear, launch the dedicated simulated account. Reuse the same directory after shutdown or recovery. The profile refuses an approved ledger, an approved paper or Futures profile, shadow capture, preview, a custom fee override, or a Production release. The existing ledgers remain parked.

```powershell
$env:ARBIX_GUARDED_SPOT_RESEARCH_DIR = Join-Path $PWD.Path 'tmp\guarded-spot-btc-20261223'
$env:ARBIX_RESEARCH_VALIDATION_PATH = (Resolve-Path 'tmp\guarded-spot-holdout-20261223\validation-index.json').Path
.\scripts\Start-Arbix.ps1
```

1. Open [Home](http://127.0.0.1:5173/). Confirm **Guarded research**, **STOPPED**, 20 USDT simulated Spot, no Futures controls, zero open exposure for a new ledger and live locked. In **Session minutes** and **Max entries**, keep the first-session defaults of **3** and **1**, then click **Start Research Session** once. The allowed ranges are 1–4 minutes and 1–3 entries. Each explicit Start validates three bounded unsigned Binance responses for BTC rules, turnover, and depth before opening the one BTC feed. A failed refresh leaves the session stopped.
2. Review **Home**, **Positions** and **Strategies**. Positions use the same fill and chart projections as the existing executor. A qualifying BUY must clear the fresh confirmed-candle, fees, sizing, market rules, position protection, aggregate exposure and loss gates. Abstention is valid. Only a committed entry consumes the limit.
3. Use **Stop & Drain** for normal drain, or let the session limits initiate it. Stay on the dashboard until **SAFE TO EXIT**. Use **Emergency Stop** for a safety incident. A genuine failed or partial drain with a tradable remainder requires the documented **Reconcile and Drain** on the same ledger, then an explicit latch reset. A settled position's residual below its legal base lot is recorded as separately segregated BTC with no buying power or assumed sale value. Its cost is included in the closed result. Press **Enter** in the original launcher on safe exit.
4. Export each closed or unresolved position after the launcher no longer owns the ledger, replacing `1` with the ID from **Positions**. Inspect the strategy confirmation, Binance receipt identity, exact simulated fill levels, fee assets, protection, partial exits, any residual, and account settlement. Keep every result and unresolved record. Review before entering any independently accepted BTC scope evidence in the standard review manifest. No research record updates that manifest or grants an approval. [Research workspace](RESEARCH_WORKSPACE.md#paper-review-boundary)

```powershell
Push-Location .\apps\market-engine
node --import tsx src/research/guarded-spot-evidence-cli.ts ../../tmp/guarded-spot-btc-20261223 1
Pop-Location
```

### Paired paper profile after evidence review

Run only after approval, from Development. Close the preview and supply a reviewed Futures manifest. The example below uses the existing prepared ledgers. Do not replace or reseed them.

```powershell
$inputs = (Resolve-Path 'tmp\approved-paper-inputs').Path
$trial = (Resolve-Path 'tmp\session-validation-cV76cl').Path
$env:ARBIX_LIVE_TRADING = '0'
$env:MAX_SAFETY_CAPITAL_LIMIT = '50'
$env:ARBIX_SPOT_PAPER = '1'
$env:ARBIX_FUTURES_PAPER = '1'
$env:ARBIX_SPOT_PAPER_AUTOMATION = '0'
$env:ARBIX_FUTURES_PAPER_AUTOMATION = '0'
$env:ARBIX_SPOT_PAPER_BUDGET = '20'
$env:ARBIX_FUTURES_PAPER_BUDGET = '20'
$env:ARBIX_SPOT_PAPER_DB = Join-Path $trial 'spot.sqlite'
$env:ARBIX_FUTURES_PAPER_DB = Join-Path $trial 'futures.sqlite'
$env:ARBIX_BINANCE_CATALOGUE_PATH = Join-Path $inputs 'catalogue.json'
$env:ARBIX_RESEARCH_CONFIG = Join-Path $inputs 'research.json'
$env:ARBIX_FUTURES_PAPER_MANIFEST = Join-Path $inputs 'futures.json'
$env:ARBIX_SPOT_FEES = Get-Content -Raw -LiteralPath (Join-Path $inputs 'spot-fees.json')
$env:ARBIX_MARKET_SYMBOLS = (Get-Content -Raw -LiteralPath (Join-Path $inputs 'spot-base-symbol.txt')).Trim()
$env:ARBIX_MARKET_INTELLIGENCE_PUBLIC = '1'
Remove-Item Env:ARBIX_READ_ONLY_PREVIEW -ErrorAction SilentlyContinue
.\scripts\Start-Arbix.ps1
```

1. With automation off, verify STOPPED, separate 20 USDT allocations, flat ledgers and the USD 50 cap or lower configured ceiling. Enter one minute and one entry. Click **Start Session** explicitly and verify preflight and fresh observations. Confirm no entries occur. Stop, verify **SAFE TO EXIT** and close with Enter.
2. For a separately approved automation pass, reuse the flat isolated ledgers and current reviewed inputs. Set the automation flag to `1` for each approved product and relaunch manually. Keep the one-minute and one-entry limits. Allow the timer or entry cap to initiate drain. Stop if resources, freshness or safety require it. Never force an opportunity.
3. Record the eligible candidate, risk decision, fills, fees, funding, settled P&L, open positions and stop state. If no opportunity qualifies, record execution as **NOT OBSERVED**. Preserve retained exposure and complete explicit recovery before resetting.
4. After a flat close, set both automation flags to `0` and reopen the same ledgers. Reconcile balances, entries, exits, reservations and settled P&L. Close with Enter and preserve evidence.

## Development operator paper policy

Use **Settings → Operator controls** after opening the normal Development paper profile and confirming the session is stopped, all positions are resolved and recovery is clear. The settings form uses existing paper cash and Futures margin to verify new caps and records each saved revision. The separate launch switches still determine which ledgers and automation may run. Entry toggles in Settings can deny new trades. Existing stops and recovery remain available.

- Keep fields empty to retain launch and engine limits. A saved cap can only tighten the existing admission path. Session defaults use the saved entry or duration cap when the header field is blank.
- Use a base asset, pair or product-qualified Binance ID. Blocks override allows. Allowlist mode restricts new screening, backtests and entries. Select only configured publishers to mute.
- The monthly policy uses UTC booked net plus negative net unrealized P&L. A triggered lock persists until the next UTC month. It blocks admission and uses the normal paper drain even after restarting. Missing market evidence prevents entry. A loss limit cannot guarantee an exit price.
- The read-only preview and guarded BTC pilot cannot edit this policy. Binance planning allocations are available only through fresh account evidence in the normal, explicitly enabled Development profile. They remain independent of the simulated paper limits. Use no credentials for preview or offline checks. [Binance account operator guide](BINANCE_READ_ONLY_ACCOUNT.md)
