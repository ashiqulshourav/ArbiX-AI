# Central application operator runbook

ArbiX uses one Windows launcher, one loopback listener on **127.0.0.1:5173**, and one dashboard/API origin. The fixture preview opens no financial ledger. The optional Binance Spot and USDⓈ-M Futures profiles each open their explicitly configured ledger. Use the current checkout from Development and keep Production artifacts and state separate.

## Close the existing session

If a launcher already owns port 5173, use its original terminal. For an active paper session, stop new entries and wait for **SAFE TO EXIT** before pressing Enter. Confirm the launcher reports closure and releases the ledger writer. If the session requires recovery, retain its ledger and follow the current reconciliation procedure. [Trading sessions](TRADING_SESSION_RUNBOOK.md#read-status-and-stop) · [Writer ownership](SAFETY_INVARIANTS.md#writer-ownership)

## Prepare and launch

From the checkout root, verify the prepared dashboard after the old sessions close.

```powershell
pnpm --config.verify-deps-before-run=false --filter @arbix/market-engine exec node --import tsx src/api/prepare-dashboard.ts --verify
```

If verification reports a missing or stale bundle, run the same command once without `--verify`. It reuses compatible staged output in `tmp/arbix-dashboard` if available. Launch only after the bundle passes verification. The canonical launcher serves the dashboard and API together. Keep earlier artifact receipts with their original checkouts.

```powershell
.\scripts\Start-Arbix.ps1 -Preview
```

Open [Home](http://127.0.0.1:5173/) and [Markets](http://127.0.0.1:5173/markets). Confirm **DEMO DATA** and **Read-only · STOPPED**. In Markets, search **SOL** to see both products. The preview cannot start a feed even if the launcher shell contains Spot opt-in settings. Press **Enter** in the launch terminal and wait for `ArbiX API closed. No paper ledger was opened.`

For an approved paper session, close the preview and follow the unified session runbook using the same launcher without `-Preview`. Home and Positions use `/` and `/positions`. The `/api/terminal` API remains the active terminal data path. [Trading session procedure](TRADING_SESSION_RUNBOOK.md)

For separately opted-in Development account inspection, use the same launcher with `-BinanceAccountReadOnly` and both automation flags off. Enter the dedicated HMAC key at the masked local prompts. An explicit dashboard refresh begins the first permission check. [Binance account operator guide](BINANCE_READ_ONLY_ACCOUNT.md)

## Preview saved shadow research

From a clean Development PowerShell at the checkout root, select an existing tape folder and the saved validation index. The preview reads those files without capture or writes. Keep this mode open only while viewing the saved evidence. The original launcher closes on **Enter**.

```powershell
$env:ARBIX_RESEARCH_SHADOW_PREVIEW_DIR = (Resolve-Path 'tmp\operator-shadow').Path
$env:ARBIX_RESEARCH_VALIDATION_PATH = (Resolve-Path 'tmp\guarded-spot-holdout-20261223\validation-index.json').Path
.\scripts\Start-Arbix.ps1 -Preview
```

Open [Strategies](http://127.0.0.1:5173/strategies), [Home](http://127.0.0.1:5173/) or [Positions](http://127.0.0.1:5173/positions). **SHADOW** shows positions from the saved tapes, **Archived forward shadow** shows the separate saved validation batch, and **DEMO DATA** identifies the fixture portfolio. Research Start and other mutations stay disabled. [Verification](TESTING_AND_ACCEPTANCE.md#read-only-shadow-preview-browser-verification)
