# PAPER-03 bounded public-market paper trial

Use one supervised Binance and Bybit session with BTC/USDT or ETH/USDT. BTC/USDT is the default. Set `ARBIX_PAPER_03_PAIR=ETH/USDT` explicitly for ETH. The pair, both venues and its reference mark are fixed when the launcher starts. Discovery and rules refresh use the same scope as scanning, admission and the monitor. Close the session and create a fresh isolated ledger to choose another pair. A public trial requires separate approval. [Phase 2 verification](TESTING_AND_ACCEPTANCE.md#multi-exchange-phase-2-scoped-paper-session)

The Phase 3 OKX profile is available to in-process offline fixtures only. All commands in this runbook keep the Binance–Bybit scope and leave OKX without an allocation. The BTC/USDT REST check confirmed the market cap units and published regular taker rate, and left the mandatory quote-minimum evidence unresolved. The existing 10 and 15 USDT targets also exceed the 40 USDT marked inventory budget when funding all six directions. A three-venue trial remains blocked. [Phase 3 offline verification](TESTING_AND_ACCEPTANCE.md#multi-exchange-phase-3-offline-okx) · [Public metadata and funding](TESTING_AND_ACCEPTANCE.md#phase-3-okx-btcusdt-public-metadata-verification)

The existing PAPER-01 coordinator can make at most one guarded submission per Start, including a submission the executor rejects. Stop is requested 90 seconds after an accepted Start, including discovery time. Stop can finish later while it drains and closes the feeds. Both venues must supply usable rules and support a funded shared quantity before connections open. The profile tries the 15 USDT and then 10 USDT reference sizes on the shared quantity grid and checks fee-inclusive holds against current paper balances and allocations. Executable prices, depth, fees and eligibility are revalidated from live books by the scanner and guarded executor.

The profile uses at most a 40 USDT paired limit and honors a lower protected startup ceiling. At the default settings, the paper wallet starts with 20 USDT at Binance and up to 18 USDT worth of the selected base asset at Bybit at the captured mark. The baseline funds buying on Binance and selling on Bybit. The scanner evaluates both directions. The coordinator checks actual venue-local funding before ranking and again at delayed recheck. PAPER-01 still requires separate explicit opt-in. [Safety invariants](SAFETY_INVARIANTS.md)

## Prepare the dashboard separately

From the repository root, close any other ArbiX session and prepare the dashboard once when the PC has capacity. With the existing dependencies installed, this foreground command only builds and records the lightweight dashboard under checkout scratch. It holds the same checkout lock as the launcher. It starts no API or feeds and makes no exchange requests.

```powershell
pnpm --filter @arbix/market-engine exec node --import tsx src/api/prepare-paper03-dashboard.ts
if ($LASTEXITCODE -ne 0) { throw 'PAPER-03 dashboard preparation failed.' }
```

Trial launch, reopen and read-only preview require this verified prebuild from the same checkout. They refuse missing, stale or mismatched artifacts before opening the paper database or listening. If refused, close other ArbiX sessions, allow the PC to settle, and run the preparation command separately. Ordinary launches with the preview flag and PAPER-03 profile unset retain their normal build workflow.

## Preview the dashboard with feeds off

Close any existing ArbiX session. Prepare the dashboard using the command above if the current checkout lacks a verified build. In a fresh PowerShell terminal at the repository root, use a new preview ledger. The preview uses the prebuilt dashboard without a market reference mark.

```powershell
$ErrorActionPreference = 'Stop'
Remove-Item Env:ARBIX_PAPER_03_PAIR, Env:ARBIX_PAPER_03_BTC_MARK_USDT, Env:ARBIX_PAPER_03_ETH_MARK_USDT -ErrorAction SilentlyContinue
$preview = (New-Item -ItemType Directory -Path (Join-Path $PWD.Path ('tmp\arbix-preview-' + [guid]::NewGuid().ToString('N')))).FullName
$env:ARBIX_DATABASE_PATH = Join-Path $preview 'preview.sqlite'
$env:ARBIX_READ_ONLY_PREVIEW = '1'
$env:ARBIX_ENABLE_PAPER_AUTOMATION = '0'
.\scripts\Start-Arbix.ps1
```

Open the monitor and confirm **Read-only preview**, **STOPPED**, **Paper automation · Disabled**, and a disabled **Start** button. Market Economics displays **Quote economics unavailable.** The server rejects Start with HTTP 409. Stop and Emergency stop retain their existing protections. To close a healthy preview, press **Enter** in the launcher terminal and wait for `ArbiX API and paper database closed.` Close the preview shell before any separately approved trial. [Local monitor](http://127.0.0.1:5173/paper-execution) · [Offline verification](TESTING_AND_ACCEPTANCE.md#strict-read-only-preview)

## Launch and check STOPPED after operator approval

Use a fresh PowerShell terminal in the repository root. Set `$pair` to `ETH/USDT` for an approved ETH trial. The single public Binance REST lookup supplies the corresponding reference mark for the paper baseline. It leaves the WebSocket feeds off. Continue only after a valid reference response for the selected symbol.

```powershell
$ErrorActionPreference = 'Stop'
$pair = 'BTC/USDT' # Set to 'ETH/USDT' for an approved ETH trial.
$symbol = $pair.Replace('/', '')
$mark = Invoke-RestMethod "https://data-api.binance.vision/api/v3/ticker/price?symbol=$symbol" -TimeoutSec 10
if ($mark.symbol -ne $symbol -or [string]$mark.price -notmatch '^\d+(\.\d+)?$' -or [decimal]$mark.price -le 0) { throw "Invalid $pair reference mark." }
$trial = (New-Item -ItemType Directory -Path (Join-Path $PWD.Path ('tmp\paper-03-' + [guid]::NewGuid().ToString('N')))).FullName
$mark | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $trial 'reference.json') -Encoding UTF8
[DateTime]::UtcNow.ToString('o') | Set-Content -LiteralPath (Join-Path $trial 'reference-utc.txt') -Encoding UTF8
Remove-Item Env:ARBIX_READ_ONLY_PREVIEW, Env:ARBIX_CAPITAL_ALLOCATIONS, Env:ARBIX_PAPER_WALLET_BASELINE, Env:ARBIX_PAPER_03_BTC_MARK_USDT, Env:ARBIX_PAPER_03_ETH_MARK_USDT -ErrorAction SilentlyContinue
$env:ARBIX_DATABASE_PATH = Join-Path $trial 'paper.sqlite'
$env:ARBIX_PAPER_03_PAIR = $pair
$markEnv = if ($pair -eq 'ETH/USDT') { 'ARBIX_PAPER_03_ETH_MARK_USDT' } else { 'ARBIX_PAPER_03_BTC_MARK_USDT' }
Set-Item -Path "Env:$markEnv" -Value ([string]$mark.price)
$env:ARBIX_ENABLE_PAPER_AUTOMATION = '1'
Write-Host "PAPER-03 evidence directory $trial"
.\scripts\Start-Arbix.ps1
```

Open the Paper Execution Monitor. Confirm **STOPPED**, **Paper automation · Enabled for this launch**, the selected pair and reference mark, **Venue scope · Binance and Bybit**, the funded direction, both actual allocations, zero active and unresolved cycles, SQLite **File-backed**, and zero active capital exposure. For a command-line record, make a single scoped status read in a second PowerShell terminal while STOPPED. [Paper Execution Monitor](http://127.0.0.1:5173/paper-execution)

```powershell
$preflight = Invoke-RestMethod 'http://127.0.0.1:5173/api/status?view=paper-execution' -TimeoutSec 5
$preflight.paperMonitor.trial
$capital = $preflight.paperMonitor.capital
$capital | Select-Object activeGlobalCapitalLimit, activeGlobalExposure
$capital.exchangeAllocations | Select-Object binance, bybit
```

Confirm `paperMonitor.capital.exchangeAllocations` reports 20 USDT on Binance and 20 USDT on Bybit at the default 40 USDT trial ceiling, or half the intended lower protected ceiling on each venue. The active global limit must match the intended trial ceiling and active exposure must be zero. Leave the engine STOPPED if any field is missing or differs. When the operator approves continuation, click **Start** once in Engine Control.

If the dashboard reports a Start response error, check the current engine state with the scoped status read above before taking another control action. The engine can have accepted Start before the response reached the dashboard. Record the error and observed state, then follow the existing Stop and recovery procedure as needed. [Scoped response verification](TESTING_AND_ACCEPTANCE.md#paper-03-scoped-metadata-start-response)

## Interpret bidirectional funding

After Start has loaded valid rules and selected a shared size, the existing scoped status includes `paperMonitor.trial.bidirectionalFunding`. Open the captured RUNNING or final monitor JSON and inspect `selectedSize` for the actual trial size and `minimumLegalSize` for the smallest size allowed at the reference. Each row reports base and fee-inclusive USDT needed per venue and the marked value of funding both directions. An unavailable row means the reference calculation could not establish a valid size and supported quote-fee model.

This report prices starting inventory at the reference. The capital manager separately checks the active exposure and allocation limits at admission. Fresh book prices, local holdings, active holds, rules and risk can still reject either direction. At the saved BTC and ETH reference marks, funding the selected sizes in both directions required 58.9700014656 and 59.6922312 USDT respectively. Smaller legal sizes can fit within 40 USDT under those saved rules. The trial retains its original one-direction baseline and creates no new inventory or transfers. [Funding calculation](TESTING_AND_ACCEPTANCE.md#multi-exchange-phase-1-bidirectional-paper-selection)

## Observe, stop and capture

1. Check both venue rows for **connected** and **fresh** on the selected pair, and note the base quantity and Stop deadline. If the catalogue cannot select a funded common size, either feed cannot synchronize during the trial, or the runtime reports a storage or control error, record the observed reason. Stop early if needed using the existing controls.
2. Watch **Market Economics** for both directions, their UTC evaluation times, the fee-only break-even spread and the distance from the configured minimum net. Positive shortfall means below the minimum. Funding reflects the fee-inclusive amounts and venue-local holdings and allocations at the evaluation. **Best funded this session** is the highest signed estimate among funded observations and can be negative. A stale quote is historical, and unavailable fields indicate missing validated evidence. Watch **Candidate and recheck** separately for genuine detection, delayed recheck and any actual rejection or executor result. A recheck must see newer fresh evidence and the existing executor must approve venue-local inventory, risk, rules, and paired capital. Never widen allocations or bypass a guard to obtain a fill.
3. If a submission occurs, inspect both legs, their fee amounts, any active hold and the residual exposure. Let the 90-second deadline request Stop while conditions remain safe. Use **Stop → Confirm stop** if the session needs to end early. Use **Emergency stop** when immediate admission blocking is necessary. Record the UTC time and reason for any manual control action. If the runtime stops cleanly, confirm **STOPPED** with zero active and unresolved cycles and review the finalized session result. If status is **ERROR** or exposure remains unresolved, record it as such and keep the ledger and its reservations intact.
4. Save one monitor snapshot during RUNNING if both books are fresh. After Stop, save the final evidence before pressing Enter. The same snapshots include `paperMonitor.marketEconomics`. The quotes are held in memory, so the automation-off reopen will show economics unavailable. Compare durable balances, holds and settled P&L on reopen. Use a second PowerShell terminal and set `$trial` to the absolute evidence directory printed at launch. These reads reuse existing APIs and leave the scanner and controls alone.

```powershell
$trial = '<absolute PAPER-03 evidence directory printed at launch>'
$api = 'http://127.0.0.1:5173/api'
Invoke-RestMethod "$api/status?view=paper-execution" | ConvertTo-Json -Depth 12 | Set-Content -LiteralPath (Join-Path $trial 'running-monitor.json') -Encoding UTF8
```

After Stop, before closing the launcher, run the following in the same evidence terminal.

```powershell
Invoke-RestMethod "$api/status?view=paper-execution" | ConvertTo-Json -Depth 12 | Set-Content -LiteralPath (Join-Path $trial 'final-monitor.json') -Encoding UTF8
Invoke-RestMethod "$api/portfolio" | ConvertTo-Json -Depth 12 | Set-Content -LiteralPath (Join-Path $trial 'final-portfolio.json') -Encoding UTF8
Invoke-RestMethod "$api/capital" | ConvertTo-Json -Depth 12 | Set-Content -LiteralPath (Join-Path $trial 'final-capital.json') -Encoding UTF8
```

## Verify durable reopen

Press Enter in the launcher terminal after reviewing Stop. A successful close prints `ArbiX API and paper database closed.` The dashboard Emergency stop control also latches an already STOPPED engine. With a latch active, Enter still runs cleanup and the launcher returns code 1. Record the latch separately from any listener or SQLite close failure. After the original launcher exits, reopen in the first PowerShell terminal with the same `ARBIX_DATABASE_PATH`, pair, matching mark and ceiling, and automation explicitly off. Keep the pair and mark set so reopen uses the same verified dashboard prebuild. Use the reopen for read-only comparison and retain any reported latch. [Post-trial findings](TESTING_AND_ACCEPTANCE.md#paper-03-post-trial-investigation)

```powershell
$env:ARBIX_ENABLE_PAPER_AUTOMATION = '0'
.\scripts\Start-Arbix.ps1
```

Compare reopened cycle and leg outcomes, settled P&L, paper balances, and reservation state against the saved evidence. A clean finalized settlement has matching ledger results and no retained hold for that cycle. If startup reports an interruption or an unresolved cycle, review the existing latch and retained holds. Use [stale writer recovery](../README.md#recover-a-stale-local-writer-lock) only after positive confirmation that a leftover lock's recorded owner is absent on the original host. The current dashboard exposes lifecycle controls, with reconciliation and recovery available through the reviewed in-process paper path. Preserve the ledger for that path and keep exposure reserved when the evidence needed for recovery remains unavailable.

Record the commit, selected pair, UTC Start and Stop, whether both books were fresh, actual candidate/recheck and guard outcomes, settlement and reopen results, and the evidence directory. A clean, fresh session with no eligible candidate establishes feed and lifecycle behavior. Recheck, fill, settled profitability or recovery evidence remains open wherever those events were absent. Leave OPS-02 pending and use no induced failure or forced fill for this public-market trial. [BTC timed trial evidence](TESTING_AND_ACCEPTANCE.md#paper-03-second-supervised-public-trial) · [ETH trial evidence](TESTING_AND_ACCEPTANCE.md#paper-03-supervised-ethusdt-public-trial)
