# ArbiX Production release candidate

Production files go outside the Development checkout under `ArbiX-Production\releases\<version>`. Mutable configuration, databases, logs and backups belong under the separate `ArbiX-Production\state` directory. Use the system Node runtime with the ABI in the release manifest. Each release carries its dashboard, transpiled runtime and installed runtime dependencies. It uses no files from the active Development tree. The launcher refuses live trading.

## Continuous Production and native protection

Production entry enablement is an operator decision without a 30/60/120-minute timer. A fresh, complete exchange reconciliation must precede enablement. Reconcile Spot available and locked assets, Futures balances, margin and position side, all open regular and protective orders, fees, funding and fills against the durable journal. Unmatched exposure, unknown order outcomes or missing or duplicate protection block entries. A repeat restart reads existing order IDs and never repeats a submission. Every new trade also requires independent pricing, sizing, capital and portfolio risk checks, an atomic reservation and the configured count and cooldown. Current builds expose no live entry switch or real exchange drain.

Use the following distinct operator actions in the Production acceptance procedure:

| Action | Required effect |
| --- | --- |
| Trading Enabled | Allow qualifying new entries only after successful reconciliation and operator enablement. |
| Trading Disabled | Block fresh entries immediately. Finish verifying protection for any already-accepted fill. Keep positions and exchange orders. |
| Graceful Shutdown | Stop local analysis and finish or report pending local operations. Keep accepted exchange orders in place. |
| Reconcile & Drain | Obtain separate confirmation and reconcile exact exchange-owned exposure before executing a guarded closure. |
| Emergency Protection | Record a separate confirmed action, freeze entry admission, retain accepted orders and escalate unresolved exposure for explicitly authorized handling. |

Native workflow stages should retain deterministic client IDs, account evidence, reserved capital, fills, their commissions, and Binance order and list IDs. For Spot, verify the OCO and its legs against actual net base and legal sell quantity after base fees, including sub-lot residue. For isolated USDⓈ-M Futures verify both mark-price triggers, reduce-only quantity for one-way mode, or `closePosition` scoped to the appropriate LONG/SHORT leg in hedge mode. An interrupted or rejected request retains the reservation and any known good protection. Repair uses read-back first. It must never duplicate an ambiguous protection request. Previously accepted static protection is held by Binance and can remain active during an internet outage, engine crash or PC power loss. Dynamic trailing and local strategy adjustments pause. Triggering an order does not guarantee a fill. [Binance Spot order lists](https://developers.binance.com/en/docs/catalog/core-trading-spot-trading/api/rest-api/trade) · [Binance USDⓈ-M conditional orders](https://developers.binance.com/en/docs/catalog/core-trading-derivatives-trading-usd-s-m-futures/api/rest-api/trade)

**Current boundary.** The native fixture adapter supports up to 10 positions, durable reservation and cooldown, account-wide checks and exchange-side protection reconciliation. The isolated Spot Testnet scenario passed and its original journal is retained. The staged Spot Production source adds a dedicated account baseline and scoped credential resolver. Neither the Development launcher nor the standalone release starts that assembly. A future acceptance requires a reviewed local vault, actual account snapshots, user-data recovery, fee and residual settlement, populated-state protection and an explicit unprotected-position response. Trading remains build-locked. [Spot source evidence](TESTING_AND_ACCEPTANCE.md#spot-production-source-preparation-and-product-isolation)

## Isolated Binance Testnet preparation

1. Open [Binance Spot Test Network](https://testnet.binance.vision/) and generate a dedicated HMAC key. For USDⓈ-M, open Binance **Demo Trading**, select **USDⓈ-M Futures**, and create a separate HMAC key in Demo API Management. Use virtual balances and keep Production credentials outside this shell. The pinned REST origins are `https://testnet.binance.vision` for Spot and `https://demo-fapi.binance.com` for Futures. Use the read permission where the environment exposes it. Spot Testnet does not implement `/sapi` permission introspection. [Spot Testnet reference](https://developers.binance.com/en/docs/products/spot/testnet/general-info) · [USDⓈ-M Demo API reference](https://developers.binance.com/en/docs/products/derivatives-trading-usds-futures/general-info) · [Binance Demo setup](https://www.binance.com/en/support/faq/detail/ab78f9a1b8824cf0a106b4229c76496d)
2. Open a separate PowerShell window at the Development checkout. Select one product per invocation. Paste the selected Testnet key and secret into the masked prompts. Keep paper and Production sessions separate. The command performs signed inventory GETs against the selected host only. It returns a sanitized counts receipt under `%LOCALAPPDATA%\ArbiX-Testnet\spot\receipts` or `%LOCALAPPDATA%\ArbiX-Testnet\usdm\receipts`. It opens no order ledger and submits no order. Use a clean single-asset USDT Futures Demo profile. An unavailable or inconsistent snapshot leaves that product unverified.

   ```powershell
   .\scripts\Check-ArbixTestnet.ps1 -Product Spot
   .\scripts\Check-ArbixTestnet.ps1 -Product UsdM
   ```

   On failure, share only the printed `endpoint`, `stage`, `category`, `httpStatus`, `binanceCode` and any `field` and `issue`. No receipt is written for a failed check. A parsing failure with HTTP 200 means the response could not be decoded. A Binance `-1021` is a timing rejection and `-1022` is a signature rejection. A `-2015` leaves the key, IP restrictions and permissions ambiguous. Keep the existing permissions and use the masked prompts. [Binance Spot error codes](https://developers.binance.com/en/docs/products/spot/errors)

3. Retain the baseline receipts and record the selected Testnet symbol, filters, fee assets, allowed Futures mode, and existing virtual balances and orders. Classify any preexisting positions, orders and Spot faucet assets before any execution verification. Isolate acceptance records under `%LOCALAPPDATA%\ArbiX-Testnet\spot` and `\usdm`. Use a new dedicated native acceptance journal for later order receipts. It must remain outside the Development, rc.9 and Production state directories. The inventory probe does not initialize an order-capable driver, and its flags cannot enable one.
4. Stop at inventory review until the operator separately approves an exchange test. For the approved test, verify a minimum legal Testnet entry, an IOC partial-fill case, and the actual Binance OCO or USDⓈ-M protective orders using fill and order IDs. Confirm sellable base after commission or exact isolated Futures side and reduce-only/close-position parameters. Exercise Trading Disable and local disconnect without cancelling protection. After a native Testnet TP or SL closes the position, reopen the same Testnet journal, reconcile fills, fees, funding, remaining inventory and protective siblings, and verify a second reopen adds no order. Include rejected or missing protection, stale or unavailable REST and duplicate client IDs in supervised acceptance. A missing or ambiguous result remains blocked. Demo API support and exchange timing still need verification. [Native protection requirements](#continuous-production-and-native-protection)

### Futures Demo readiness

If the main Binance website is unavailable, use the official Binance app and select **Futures → … → Demo Trading**, then **USDⓈ-M**. Create a dedicated system-generated HMAC key from the account menu in Demo Trading or the direct [Demo API Management page](https://demo.binance.com/en/my/settings/api-management). If the app does not expose key management and the direct page cannot complete sign-in, leave signed testing pending. Use virtual funds only. [Official app instructions](https://www.binance.com/en-AE/support/faq/detail/9be58f73e5e14338809e3b705b9687dd)

```powershell
.\scripts\Check-ArbixTestnet.ps1 -Product UsdM
```

The existing probe is GET-only on the [official Demo REST host](https://developers.binance.com/en/docs/products/derivatives-trading-usds-futures/general-info#testnet-api-information). After connectivity and signed inventory pass, the isolated Futures transport must verify fresh available margin, position and margin mode, fees, funding and symbol rules before reserving capital. Retain the default aggregate maximum of 10 and existing cooldown and exposure limits. The native contract must verify mark-triggered TP and SL as correctly scoped conditional orders, retain the reservation if either outcome is unknown, and reconcile fills, funding and the remaining sibling before releasing it. The existing fixture contract covers the protections. The isolated Demo order transport and exchange acceptance remain pending.

### Supervised Spot native protection scenario

Run the separately scoped GET-only preflight with the existing Spot Testnet key at the local masked prompts. The receipt records ETH and USDT free and locked balances, the open-order count, the count of non-quote assets with positive virtual balances, and applicable planning commission or safe failure metadata. It has no submission switch. Never enter a Production key.

```powershell
.\scripts\Check-ArbixTestnet.ps1 -Product Spot -SpotProtectionPreflight
```

The proposed candidate is **ETHUSDT**, with one **0.0034 ETH LIMIT IOC BUY** for the test. The December 30 snapshot supports the indicative levels below. Refresh signed inventory, account-relevant filters, fees and Testnet book and reference prices before any exchange test. A different price, quantity or risk budget needs a fresh review. Use a dedicated native acceptance journal under `%LOCALAPPDATA%\ArbiX-Testnet\spot` with independent ownership and recovery evidence. Preserve the virtual faucet balances as a reconciled baseline and account for all unrelated holdings and orders explicitly. [Spot Testnet account and market API](https://developers.binance.com/en/docs/products/spot/testnet/rest-api)

| Planning input | Recorded example |
| --- | --- |
| Limit and entry notional | 1,574.73 USDT and 5.354082 virtual USDT |
| Indicative SELL OCO | LIMIT_MAKER at 1,653.47 and STOP_LOSS trigger at 1,566.85 USDT |
| Lot and price increments | 0.0001 ETH and 0.01 USDT |
| Minimum notional | 5 USDT. The filter applies to the market-triggered exit |
| Conservative protectable quantity for planning | 0.0033 ETH if actual fees and rounding leave at least that much. Use actual post-fill net base to set the OCO quantity |
| Planning risk | With the observed account commission of 0 and a stressed exit at 1,562.93 USDT, modeled loss is 0.04012 USDT for all 0.0034 ETH sellable, or 0.196413 USDT with only 0.0033 ETH sellable and zero realizable value for the remainder. Require a verified fee-inclusive stressed loss of at most 0.30 USDT and a reservation within 20 virtual USDT and the existing 50 USDT combined ceiling |

After separate authorization and a verified, isolated Spot Testnet transport, run the following sequence once:

1. Reconcile the journal, virtual balances, orders, owned exposure and reservations. Confirm no pending or unrelated orders, verify the 10-position maximum, and limit this scenario to one new position. Reserve the fee-inclusive capital durably before sending the single IOC with its own client ID.
2. Read the IOC by client ID, then reconcile its Binance exchange ID and terminal executed quantity against the complete trades and commissions for that order. A zero fill ends the entry attempt. Round net owned base down to its legal sell lot. Use neither unrelated faucet ETH nor dust to inflate the protective quantity. If a real partial fill is too small to protect, retain the reservation, block entries and escalate the unresolved exposure for separately authorized handling.
3. Verify the SELL OCO list and both legs by GET. Record the entry ID, OCO list ID, leg IDs and their client IDs, common exact sell quantity, types, levels and accepted status. Each leg must reference the same OCO list. The journal links the list to the recorded entry. Require matching locked base and keep any residue separate. Unknown placement outcomes require read-back before repair. A stop trigger alone does not establish a fill. [Binance OCO rules](https://developers.binance.com/en/docs/catalog/core-trading-spot-trading/api/rest-api/trade) · [Symbol filters](https://developers.binance.com/en/docs/products/spot/filters)
4. Disable trading and confirm both accepted protective orders remain and further entries are blocked. Shut down locally with protection intact. Reopen the same journal twice. Confirm either the same accepted IDs and quantity, or verify any exchange-side fills, fees, cancelled sibling and remaining virtual inventory before releasing the reservation. Extra, missing or ambiguous orders require recovery. Never replay an uncertain entry.

Use the isolated Development launcher for the supervised scenario:

```powershell
.\scripts\Start-ArbixSpotTestnetProtection.ps1 -Mode Plan
```

`Plan` uses signed GETs at `https://testnet.binance.vision`, verifies the complete balance snapshot and open orders, and prepares the proposed entry using fresh filters, fees and depth. It can initialize the separate journal at `%LOCALAPPDATA%\ArbiX-Testnet\spot\native-protection\acceptance.sqlite`. The baseline keeps pre-existing virtual holdings outside strategy-owned exposure. It binds to the Testnet account UID, or to a fingerprint of the same authenticated Testnet key when no usable UID is supplied.

**Authorization boundary.** After separately approving the supervised test, run `.\scripts\Start-ArbixSpotTestnetProtection.ps1 -Mode Execute`, review the newly printed quantity, limit, take-profit, stop, reserve and stressed loss, and type that run's exact `APPROVE SPOT TESTNET <code>` in the local terminal within 90 seconds. Decline if any input or limit is unexpected. The launcher revalidates the unchanged plan immediately before the single IOC. A capital, market, risk, account or fee change can reject the submission. The journal permits one entry attempt over its lifetime, even if it times out or returns zero fills. After the attempt, the only follow-up command is `.\scripts\Start-ArbixSpotTestnetProtection.ps1 -Mode Reconcile`. It uses GETs, preserves accepted protection and leaves ambiguous exposure in recovery. Preserve that journal on all errors. The launcher remains limited to this ETHUSDT Spot Testnet scenario. Actual exchange order acceptance, exchange-side survival and Production activation have their own gates.

## Stage and verify

From the Development checkout, verify the canonical dashboard and prepare it only if its bundle is stale. Stage a new immutable version with the existing dependencies. The staging command prints the exact folder. [Bundle verification](CENTRAL_APPLICATION_RUNBOOK.md#prepare-and-launch)

The stager requires the verified canonical bundle in the current Development cache. It packages the reachable Binance runtime modules and their dependencies. Previous releases, databases and receipts remain with their recorded rollout and rollback procedures.

```powershell
Push-Location .\apps\market-engine
node --import tsx src/api/stage-production.ts 0.1.0-rc.1
Pop-Location
```

Copy only the verified staging folder into a new, previously absent Production version directory. Do not copy Development databases, environment, dependencies from other builds or old browser profiles. In the new release folder verify it independently and preview it only after the existing port 5173 session closes. Read-only preview opens no financial ledger. With no Production paper config, the launcher defaults to preview.

```powershell
.\Start-Arbix.ps1 -Verify
.\Start-Arbix.ps1 -Preview
```

The verifier checks every shipped file against the manifest and opens an in-memory database using the bundled SQLite native module. Hashes detect artifact drift. Establish release authenticity by retaining the manifest SHA-256 in an independent trusted record. No automatic deployment, Production trading or Windows startup task is installed.

Candidate `0.1.0-rc.1` was prepared in `D:\Dream\arbix-ai-starter\ArbiX-Production\releases\0.1.0-rc.1`. Its artifact verification, native SQLite, read-only Chromium start and backup lock denial passed. A populated-state backup, restore and rollback rehearsal is still required before deployment. [Acceptance record](TESTING_AND_ACCEPTANCE.md#consolidated-task-4-release-candidate)

Candidate `0.1.0-rc.4` is staged under `tmp/lightweight-paper-20261230/standalone/releases/0.1.0-rc.4`. Plain Node ran the precompiled server and verified dashboard on two isolated, automation-off paper ledgers in STOPPED. That smoke launch closed cleanly. Normal operation requires no editor, agent, TypeScript loader or compiler, Vite server, or test worker. The standalone paper profiles and the experimental Development cohort retain separate state. [Most recent acceptance](TESTING_AND_ACCEPTANCE.md#december-30-execution-blockers-and-lightweight-standalone)

## Standalone Continuous Guarded Research

Use rc.5 or later and run `.\Start-Arbix.ps1 -ContinuousGuardedResearch` in a separate Windows PowerShell window. The explicit switch opens the experimental paper profile. Ordinary paper launch, approved strategy requirements and the live lock retain their original behavior. Start remains manual in Home.

RC.9 uses the same external research state as rc.8. Its existing launcher supplies precompiled guarded paper research, bounded market discovery, adaptive sizing, news, SMC, the Timeline and connectivity recovery. Settings applies the shared position cap and cooldown. Home supports an optional 1–15 minute post-cutoff management window. Close any existing launcher and take a verified continuous research backup before switching between immutable versions. Preserve rc.8 and its state receipts. Verify rc.9 before opening the real research profile.

The launch requires the external file `state/config/continuous-guarded-research.json`. The staged configuration contains:

```json
{"ARBIX_SPOT_FEES":"standard-estimate","ARBIX_FUTURES_FEES":"standard-estimate"}
```

`ARBIX_MARKET_SYMBOLS` can optionally narrow screening. The existing guarded fee parser supports reviewed overrides and exclusions. The two 20 USDT research wallets, admission journal, news records and catalogue receipts are stored in `state/continuous-guarded-research`. An optional reviewed `futures-research.json` belongs in that directory. Futures stays parked without applicable current terms. Ordinary `state/database` and `state/config/paper.json` are separate. Leave credentials out of both profiles and keep logs under external `state/logs`.

Home initially caps the session at **60 minutes and five entries**. Select those values before **Start Research Session**. The same audited paper settings allow changing those limits while stopped and flat. Stop admission and wait for **SAFE TO EXIT** before pressing Enter. Use `.\Start-Arbix.ps1 -ContinuousGuardedResearch -Backup` after a clean stop to back up the research ledgers, reviewed terms and saved catalogue receipts. The ordinary `-Backup` command still targets ordinary paper state. [Independent launch](CURRENT_HANDOFF.md#december-30-standalone-continuous-guarded-research-rc5) · [Packaging verification](TESTING_AND_ACCEPTANCE.md#standalone-continuous-guarded-research-rc5)

Keep the launcher open during a connectivity outage with open paper positions. An active session retries automatically. Home and Positions report connectivity, last fresh observation, retry state and REST fallback. From rc.7, use **Reconnect & Resume Monitoring** when a reopened session is in **RECOVERY REQUIRED** with retained positions. This mode keeps existing SL/TP, pending exits and financial latches. New entries remain blocked in **MONITORING ONLY**, even after data synchronizes. A valid protective trigger can still settle a position using fresh executable prices. Use **Reconcile and Drain** only when intending to close retained positions. It requires confirmation and can settle at a loss before SL or TP. **Stop New Entries** also requires confirmation when an open position can be settled. **Emergency Stop** retains open exposure. Reset is separate and requires flat, stopped ledgers. [Recovery verification](TESTING_AND_ACCEPTANCE.md#rc7-non-liquidating-connectivity-recovery)

## State and operator validation

The release creates separate `state\config`, `state\database`, `state\logs` and `state\backups` directories on first use. Store foreground launcher logs and acceptance receipts in the logs directory. Configuration is a local `state\config\paper.json` object of string-valued settings. Enable only explicitly reviewed paper profiles and leave automation off for baseline. Spot and Futures ledger filenames are fixed separately in Production state. Place reviewed Futures, catalogue and research input in `state\config\futures.json`, `catalogue.json` and `research.json` as applicable. Use Production-local references in those files. Keep credentials absent. [Supervised paper steps](TRADING_SESSION_RUNBOOK.md)

## Backup, update and rollback

1. Drain the session, verify **SAFE TO EXIT**, close the launcher with Enter and confirm port 5173 and both SQLite writer markers are released.
2. Run `.\Start-Arbix.ps1 -Backup` from the installed version. The launcher acquires the Production session lock, refuses unresolved writer markers and stages SQLite online-backup copies with verified integrity, then publishes a separate timestamped folder with its config and version receipt. Copy reviewed inputs from `state\config` separately and record their hashes. Inspect the backup receipt and confirm the expected ledgers are present before an upgrade.
3. Place the next release in a different version directory. Verify it and test an isolated copy of your backup before letting it open original state. Confirm application IDs, schema compatibility, allocations, balances, reservations, run latches and verified shutdown. Keep the old version and backup available.
4. For rollback, close the candidate fully. If any schema migration or state mutation occurred, keep the candidate state for audit and restore a verified compatible backup into a newly isolated state folder. Confirm ledger and configuration identity before changing the active state folder. Reopen the previous verified launcher with automation off and reconcile before any Start. No script overwrites a live ledger or silently downgrades a schema.

## rc.12 expanded guarded paper

The isolated successor uses `-ExpandedGuardedResearch`. Its external configuration is `state/config/expanded-guarded-research.json`. Its two ledgers are under `state/expanded-guarded-research`. `-ContinuousGuardedResearch` still selects the separate 20 USDT profile. The existing default Bangladesh clock, raw UTC audit timestamps, strategy panels and session identifiers remain available. Use **Pause New Entries** for a temporary pause with ongoing protection, or **Stop & Drain** for orderly settlement. Wait for **SAFE TO EXIT** or follow recovery instructions, then press Enter in the original PowerShell window. [Exact launch](CURRENT_HANDOFF.md#standalone-rc12-expanded-guarded-research)

The prepared external state has 100 USDT of simulated contributed capital per product and a 200 USDT aggregate exposure cap. Its initial available balances reflect all previous P&L. `.\Start-Arbix.ps1 -ExpandedGuardedResearch -Backup` takes a verified copy after a clean stop. Keep expanded backups with rc.12 and the original unmodified state with rc.11. rc.11 rejects the newer schemas. Rollback returns to the original rc.11 state and release. Preserve any later rc.12 trades in the rc.12 ledger and its backups. The two cohorts never run at the same time.

Futures remains parked until a scoped and fresh `futures-research.json` is available in the expanded state directory. For higher paper leverage, its optional `leverageReviews` array accepts records with `id`, `symbol`, `strategy` such as `research:breakout@1`, `side`, `maximumLeverage` (2, 3 or 5), `minimumOpenInterestNotional`, `takerFee`, `expiresAt` and `evidence`. The evidence contains a version, observation time, and backtest, out-of-sample and paper sample counts with positive net results. A 5× review also requires `highApprovalId`. Use reviewed independent evidence for each direction. Settings can cap leverage or tier further. The manager prefers 1× when it funds the existing qualifying size. Higher leverage requires normal market conditions and never raises the allowed loss. No higher-tier review was supplied for this release. Futures Demo and Production activation require separate approval and acceptance.
