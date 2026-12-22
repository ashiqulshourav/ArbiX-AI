# Unified trading session

Use the canonical Development checkout and dashboard on `127.0.0.1:5173`. Both paper profiles and both automation flags default to off. The preview rejects session mutations. Live trading is build-locked and the launcher rejects `ARBIX_LIVE_TRADING=1`. [Canonical launcher](CENTRAL_APPLICATION_RUNBOOK.md)

## Prepare and start

1. Close an earlier instance through its original launcher. Verify the current dashboard bundle using the canonical runbook. Prepare it separately only if needed.
2. Configure one or both paper profiles with explicit, separate SQLite files and budgets totaling at most USD 50 or the configured lower ceiling. Use reviewed Spot fees and an isolated Futures manifest with fee, margin and funding evidence. Confirm the automation flags independently. Leave them off for observation only. [Spot configuration](../README.md#binance-spot-paper-profile) · [Futures configuration](FUTURES_PAPER_RUNBOOK.md)
3. Before opting into entries, provide a fresh eligibility snapshot using `ARBIX_BINANCE_CATALOGUE_PATH`. Configure a current instrument-scoped Spot approval or a reviewed Futures plan using a versioned `research:<strategy>@1` identifier. The executors revalidate rules, fees, book or mark freshness, loss and reserved exposure. An expired catalogue blocks new research entries. Atomically publish a reviewed replacement to the configured path and select **Reload local catalogue** in Markets. Invalid or older snapshots are refused, and successful reload clears old candidate evidence. [Research configuration](RESEARCH_WORKSPACE.md)
4. Launch with the existing script below. Verify **STOPPED**, balances, allocations and automation settings. Set **Session minutes** from 1 to 480 and **Max entries** from 1 to 1,000 if needed. Blank fields leave those limits unset. Click **Start Session** once. Duration starts when preflight passes. A durable IOC entry, including a partial fill, consumes one shared entry slot. Exits and rejected or empty attempts consume none.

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

**Stop New Entries** initiates drain. Reaching either configured limit does the same. Allow up to 60 seconds for guarded exits. **Emergency Stop** halts and latches both profiles. A funding, depth or rules failure retains unresolved balances, reserves and protective intent. Reopen the same ledgers and original configuration, then use **Reconcile and Drain** for reduce-only recovery. Verify flat exposure and use **Reset Recovery Latch** before a new Start. A forced launcher exit can retain recovery evidence and report a nonzero exit result. [Durable recovery](SAFETY_INVARIANTS.md)

## Live execution evidence boundary

Binance request contracts use deterministic fixtures. The running application instantiates no private transport or credentials. Fixture scope covers Spot inventory with an exchange-side OCO and isolated one-way USDⓈ-M Futures with quantity-scoped reduce-only SL/TP algo orders on mark price. A triggered protective order can partially fill, expire or fail. A rejected leg or unknown outcome retains the intent and any accepted protection. Read-only reconciliation uses deterministic IDs and verified net fill quantities. Unknown exposure keeps the journal reserved. [Binance Spot OCO and order lookup](https://developers.binance.com/docs/binance-spot-api-docs/rest-api/trading-endpoints) · [Binance USDⓈ-M algo orders](https://developers.binance.com/docs/derivatives/usds-margined-futures/trade/rest-api/New-Algo-Order)

Task 4 adds percent-encoded HMAC signing through an injected vault provider and HTTP dispatcher, bounded account and trade reads, net quantity reconciliation and explicit fixture repair. The application has no provider or private transport configured. User-data recovery, production credential resolution, exchange-side protective repair and private account acceptance still require separate work and approval. Any authorized key must have withdrawals disabled. [Binance signed REST endpoints](https://developers.binance.com/en/docs/products/spot/rest-api)

## Bounded supervised paper validation

Run only after approval, from Development. Close the preview. Provide one approved Spot base and one approved Futures plan. Keep only reviewed paper inputs in the named folder. If fees, legal sizes or inventory do not fit the example budgets, stop at preflight.

```powershell
$inputs = (Resolve-Path 'tmp\approved-paper-inputs').Path
$trial = Join-Path $PWD.Path ('tmp\session-validation-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $trial | Out-Null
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
$env:ARBIX_MARKET_INTELLIGENCE_PUBLIC = '0'
Remove-Item Env:ARBIX_READ_ONLY_PREVIEW -ErrorAction SilentlyContinue
.\scripts\Start-Arbix.ps1
```

1. With automation off, verify STOPPED, separate 20 USDT allocations, flat ledgers and the USD 50 cap or lower configured ceiling. Enter one minute and one entry. Click **Start Session** explicitly and verify preflight and fresh observations. Confirm no entries occur. Stop, verify **SAFE TO EXIT** and close with Enter.
2. For a separately approved automation pass, reuse the flat isolated ledgers and current reviewed inputs. Set the automation flag to `1` for each approved product and relaunch manually. Keep the one-minute and one-entry limits. Allow the timer or entry cap to initiate drain. Stop if resources, freshness or safety require it. Never force an opportunity.
3. Record the eligible candidate, risk decision, fills, fees, funding, settled P&L, open positions and stop state. If no opportunity qualifies, record execution as **NOT OBSERVED**. Preserve retained exposure and complete explicit recovery before resetting.
4. After a flat close, set both automation flags to `0` and reopen the same ledgers. Reconcile balances, entries, exits, reservations and settled P&L. Close with Enter and preserve evidence.
