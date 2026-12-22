# Unified trading session

Use the canonical Development checkout and dashboard on `127.0.0.1:5173`. Both paper profiles and both automation flags default to off. The preview rejects session mutations. Live trading is build-locked and the launcher rejects `ARBIX_LIVE_TRADING=1`. [Canonical launcher](CENTRAL_APPLICATION_RUNBOOK.md)

## Prepare and start

1. Close an earlier instance through its original launcher. Verify the current dashboard bundle using the canonical runbook. Prepare it separately only if needed.
2. Configure one or both paper profiles with explicit, separate SQLite files and budgets totaling at most USD 50 or the configured lower ceiling. Use reviewed Spot fees and an isolated Futures manifest with fee, margin and funding evidence. Confirm the automation flags independently. Leave them off for observation only. [Spot configuration](../README.md#binance-spot-paper-profile) · [Futures configuration](FUTURES_PAPER_RUNBOOK.md)
3. Before opting into entries, provide a fresh eligibility snapshot using `ARBIX_BINANCE_CATALOGUE_PATH`. Configure a current instrument-scoped Spot approval or a reviewed Futures plan using a versioned `research:<strategy>@1` identifier. The executors revalidate instrument rules, fees, book or mark freshness, loss and reserved exposure. An expired catalogue blocks new research entries. The workspace currently loads the snapshot once at launch. Leave public market intelligence reads off for offline replay. When authorized, opt in to the shared public reader for detailed analysis of unenrolled markets. [Research configuration](RESEARCH_WORKSPACE.md)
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

Live readiness still requires an external credential resolver and reviewed signed transport, private account and fill evidence, user-data stream reconnect and reconciliation, and guarded repair or cancellation of surviving protective orders. Any future authorized key must have withdrawals disabled. The fixture adapter accepts only an external vault reference. Keep secrets out of manifests, source files, journals and chat.
