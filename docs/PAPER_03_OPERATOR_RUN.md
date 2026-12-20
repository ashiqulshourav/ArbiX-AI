# PAPER-03 bounded public-market paper trial

Use one supervised BTC/USDT session on Binance and Bybit. The existing PAPER-01 coordinator can make at most one guarded submission in the trial, including a submission the executor rejects. The existing Stop path is requested 90 seconds after an accepted Start, including discovery time. Stop can finish later while it drains and closes the feeds. Both venues must have usable market rules and a funded shared BTC quantity before connections open. The profile tries the 15 USDT and then 10 USDT reference sizes and rounds down on their shared quantity grid. Live books and the guarded executor determine eligibility.

The profile uses at most a 40 USDT paired limit, split evenly between the venues, and honors a lower protected startup ceiling. With the default trial settings, the paper wallet starts with 20 USDT at Binance and up to 18 USDT worth of BTC at Bybit using the captured reference mark. There is no pre-positioned inventory for the reverse route. PAPER-01 still requires separate explicit automation opt-in. [Safety invariants](SAFETY_INVARIANTS.md)

## Prepare the dashboard separately

From the repository root, close any other ArbiX session and prepare the dashboard once when the PC has capacity. With the existing dependencies installed, this foreground command only builds and records the lightweight dashboard under checkout scratch. It holds the same checkout lock as the launcher. It starts no API or feeds and makes no exchange requests.

```powershell
pnpm --filter @arbix/market-engine exec node --import tsx src/api/prepare-paper03-dashboard.ts
if ($LASTEXITCODE -ne 0) { throw 'PAPER-03 dashboard preparation failed.' }
```

Trial launch and reopen require this verified prebuild from the same checkout. Both refuse missing, stale or mismatched artifacts before opening the paper database or listening. If refused, close other ArbiX sessions, allow the PC to settle, and run the preparation command separately. The PAPER-03 launcher never runs Vite. An ordinary launch without the PAPER-03 mark retains its normal build workflow.

## Launch and check STOPPED after operator approval

Use a fresh PowerShell terminal in the repository root. The deliberate public Binance REST price lookup below supplies the paper baseline. It leaves the WebSocket feeds off and provides no evidence of executable prices. If it fails, stop setup and retry only when the PC and internet are available.

```powershell
$ErrorActionPreference = 'Stop'
$mark = Invoke-RestMethod 'https://data-api.binance.vision/api/v3/ticker/price?symbol=BTCUSDT' -TimeoutSec 10
if ($mark.symbol -ne 'BTCUSDT' -or [string]$mark.price -notmatch '^\d+(\.\d+)?$' -or [decimal]$mark.price -le 0) { throw 'Invalid BTC/USDT reference mark.' }
$trial = (New-Item -ItemType Directory -Path (Join-Path $PWD.Path ('tmp\paper-03-' + [guid]::NewGuid().ToString('N')))).FullName
$mark | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $trial 'reference.json') -Encoding UTF8
[DateTime]::UtcNow.ToString('o') | Set-Content -LiteralPath (Join-Path $trial 'reference-utc.txt') -Encoding UTF8
Remove-Item Env:ARBIX_CAPITAL_ALLOCATIONS, Env:ARBIX_PAPER_WALLET_BASELINE -ErrorAction SilentlyContinue
$env:ARBIX_DATABASE_PATH = Join-Path $trial 'paper.sqlite'
$env:ARBIX_PAPER_03_BTC_MARK_USDT = [string]$mark.price
$env:ARBIX_ENABLE_PAPER_AUTOMATION = '1'
Write-Host "PAPER-03 evidence directory $trial"
.\scripts\Start-Arbix.ps1
```

Open the Paper Execution Monitor. Confirm **STOPPED**, **Paper automation · Enabled for this launch**, the **PAPER-03 trial** panel, zero active and unresolved cycles, SQLite **File-backed**, and zero active capital exposure. In a second PowerShell terminal, make a single read of the scoped status endpoint while STOPPED. [Paper Execution Monitor](http://127.0.0.1:5173/paper-execution)

```powershell
$preflight = Invoke-RestMethod 'http://127.0.0.1:5173/api/status?view=paper-execution' -TimeoutSec 5
$capital = $preflight.paperMonitor.capital
$capital | Select-Object activeGlobalCapitalLimit, activeGlobalExposure
$capital.exchangeAllocations | Select-Object binance, bybit
```

Confirm `paperMonitor.capital.exchangeAllocations` reports 20 USDT on Binance and 20 USDT on Bybit at the default 40 USDT trial ceiling, or half the intended lower protected ceiling on each venue. The active global limit must match the intended trial ceiling and active exposure must be zero. Leave the engine STOPPED if any field is missing or differs. When the operator approves continuation, click **Start** once in Engine Control.

## Observe, stop and capture

1. Check both BTC/USDT rows for **connected** and **fresh**, and note the selected BTC quantity and Stop deadline. If the catalogue cannot select a funded common size, either feed cannot synchronize during the trial, or the runtime reports a storage or control error, record the observed reason. Stop early if needed using the existing controls.
2. Watch **Candidate and recheck** for detection time, delayed recheck, estimated net and fees, and the actual rejection or executor result. A recheck must see newer fresh evidence and the existing executor must approve venue-local inventory, risk, rules, and paired capital. Use the displayed outcome. Never widen allocations or bypass a guard to obtain a fill.
3. If a submission occurs, inspect both legs, their fee amounts, any active hold and the residual exposure. Let the 90-second deadline request Stop while conditions remain safe. Use **Stop → Confirm stop** if the session needs to end early. Use **Emergency stop** when immediate admission blocking is necessary. Record the UTC time and reason for any manual control action. If the runtime stops cleanly, confirm **STOPPED** with zero active and unresolved cycles and review the finalized session result. If status is **ERROR** or exposure remains unresolved, record it as such and keep the ledger and its reservations intact.
4. Save one monitor snapshot during RUNNING if both books are fresh. After Stop, save the final evidence before pressing Enter. Use a second PowerShell terminal and set `$trial` to the absolute evidence directory printed at launch. These reads reuse existing APIs and leave the scanner and controls alone.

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

Press Enter in the launcher terminal after reviewing Stop. A successful close prints `ArbiX API and paper database closed.` The dashboard Emergency stop control also latches an already STOPPED engine. With a latch active, Enter still runs cleanup and the launcher returns code 1. Record the latch separately from any listener or SQLite close failure. After the original launcher exits, reopen in the first PowerShell terminal with the same `ARBIX_DATABASE_PATH`, mark and ceiling, and automation explicitly off. Keep the mark set so reopen uses the same verified dashboard prebuild. Use the reopen for read-only comparison and retain any reported latch. [Post-trial findings](TESTING_AND_ACCEPTANCE.md#paper-03-post-trial-investigation)

```powershell
$env:ARBIX_ENABLE_PAPER_AUTOMATION = '0'
.\scripts\Start-Arbix.ps1
```

Compare reopened cycle and leg outcomes, settled P&L, paper balances, and reservation state against the saved evidence. A clean finalized settlement has matching ledger results and no retained hold for that cycle. If startup reports an interruption or an unresolved cycle, review the existing latch and retained holds. Use [stale writer recovery](../README.md#recover-a-stale-local-writer-lock) only after positive confirmation that a leftover lock's recorded owner is absent on the original host. The current dashboard exposes lifecycle controls, with reconciliation and recovery available through the reviewed in-process paper path. Preserve the ledger for that path and keep exposure reserved when the evidence needed for recovery remains unavailable.

Record the commit, UTC Start and Stop, whether both books were fresh, actual candidate/recheck and guard outcomes, settlement and reopen results, and the evidence directory. A clean, fresh session with no eligible candidate establishes feed and lifecycle behavior. It leaves recheck, fill, settled profitability or recovery evidence open wherever those events were absent. Leave OPS-02 pending and use no induced failure or forced fill for this public-market trial. [Timed trial evidence](TESTING_AND_ACCEPTANCE.md#paper-03-second-supervised-public-trial)
