# Binance USDⓈ-M Futures paper profile

Use the existing Development launcher and a separately reviewed paper manifest. The profile is implemented and verified with mocked market responses and temporary SQLite ledgers. Supervised public-data operation, fee and bracket parity, browser review and performance acceptance remain pending. [Testing and acceptance](TESTING_AND_ACCEPTANCE.md#consolidated-task-1-binance-futures-paper-and-portfolio-risk)

## Configuration

| Environment variable | Purpose |
| --- | --- |
| `ARBIX_FUTURES_PAPER` | Set to `1` to open the configured Futures paper ledger. Default is `0`. |
| `ARBIX_FUTURES_PAPER_AUTOMATION` | Set to `1` only for an approved paper session. Default is `0`. Start still requires operator action. |
| `ARBIX_FUTURES_PAPER_DB` | File-backed Development ledger. Use a dedicated Futures path and preserve existing ledger files. |
| `ARBIX_FUTURES_PAPER_BUDGET` | Explicit positive Futures allocation in USDT. The ledger must reopen with its original budget. |
| `ARBIX_FUTURES_PAPER_MANIFEST` | File path for the reviewed JSON described below. Keep this file in local Development state. |
| `ARBIX_FUTURES_FEES` | Optional explicit Futures paper/replay fee estimate policy. Missing valid fee evidence blocks new entries and Futures replay. See [fee configuration](#futures-paper-and-replay-fees). |
| `ARBIX_SPOT_PAPER_BUDGET` | Explicit Spot allocation when using both profiles. A previously initialized Spot ledger must match its original budget. Use a separately approved fresh ledger to test a different allocation. |
| `MAX_SAFETY_CAPITAL_LIMIT` | Defaults to 50. A lower ceiling is accepted. Spot plus Futures budgets and gross admission cannot exceed it. |
| `ARBIX_PAPER_CORRELATED_LIMIT` | Optional lower aggregate exposure limit. The current model treats all Binance crypto exposures as fully correlated and adds their gross values. |
| `ARBIX_PAPER_MAX_LOSS` | Defaults to 2 USDT with a configurable maximum of 5. Applies to observed portfolio drawdown and unspent stressed-loss allowance. |

The manifest root has `version: 1`, `terms` and `plans` arrays. It carries reviewed paper assumptions and validation evidence. Keep credentials and private account responses outside it.

- Each `terms` record contains `symbol`, `source`, `observedAt` in UTC epoch milliseconds, maintenance rate `maintenance`, `maxLeverage`, bracket boundary `maxNotional`, and `fundingIntervalHours`. Rates and notionals are decimal strings. Supply evidence for every retained contract. Terms older than 24 hours require review. The older `terms.fee` field cannot supply fee evidence for a new entry. The paper runtime uses the reviewed local bracket assumption and unsigned market data. [Public market data](https://developers.binance.com/en/docs/catalog/core-trading-derivatives-trading-usd-s-m-futures/api/rest-api/market-data) · [Notional and leverage brackets](https://developers.binance.com/en/docs/catalog/core-trading-derivatives-trading-usd-s-m-futures/api/rest-api/account#notional-and-leverage-brackets-user_data)

For a separate Development review while the canonical port is occupied, use the same read-only account permission checks through the console. Keep both automation flags off. Supply the existing dedicated key only at the masked local prompts. This command opens no ledger or server.

```powershell
$env:ARBIX_SPOT_PAPER_AUTOMATION = '0'
$env:ARBIX_FUTURES_PAPER_AUTOMATION = '0'
.\scripts\Start-Arbix.ps1 -BinanceAccountReadOnly -FuturesTermsOnly STRKUSDT,HOMEUSDT,ICNTUSDT
```

Choose up to three current contracts per call. The reader observes the existing cooldown and prints the symbol, observation time, validated bracket and available commission evidence. Review bracket applicability, current public funding cadence and the fee selection before writing the local Development manifest. A missing bracket keeps the contract parked. Commission can be unavailable while the bracket is valid. Use the existing explicit estimate policy only when applicable and keep its provenance separate from account commission. The exact-contract account rate expires under the reader’s existing freshness policy.
- Each `plans` record contains a unique `id`, `symbol`, `side` (`LONG` or `SHORT`), `strategy`, decimal strings `entry`, `stop`, `takeProfit`, `notional`, `stressBps` and `maxFundingRate`, and integer `maxHoldingMs`. The runtime supports one plan per contract and one open position per contract. A LONG intent sets a maximum entry price and a SHORT sets a minimum entry price. A partial IOC settles its filled portion and consumes the intent ID.
- `requestedTier` defaults to `NORMAL`. A plan needs `evidence` with a review `version`, `observedAt`, a decimal-string `takerFee` used by the review, and `backtest`, `outOfSample` and `paper` records containing `samples` and decimal-string `netAfterCosts`. Missing, stale or insufficient evidence blocks entry. The reviewed `takerFee` must match the selected rate. `HIGH` also requires a separately approved `highApproval` with `id`, `instrumentId`, `strategyId`, `policyVersion` and `expiresAt`. Runtime still chooses the lowest leverage that qualifies.

## Supervised single-contract observation

Use a separate Development manifest with `version: 1`, an `observationSymbol` containing one USDT perpetual symbol, and empty `terms` and `plans` arrays. This mode refuses automation and requires a flat ledger. The public runtime verifies trading rules, depth and mark freshness before the session becomes RUNNING. It has no entry plans. The regular admission path still requires reviewed brackets, applicable funding terms and strategy evidence.

Start at [Home](http://127.0.0.1:5173/) with Futures automation off, a 20 USDT paper budget and zero exposure. Enter **3** in **Session minutes** and **1** in **Max entries**, then click **Start Session** once. After **RUNNING**, open [Markets](http://127.0.0.1:5173/markets), set eligibility to **All**, and select the reviewed **USDⓈ-M Futures** contract. Use the 1m chart with 5m context where available. Inspect data freshness, candles, Indicators, SMC, Regime and the directional strategy assessments. Check the paper fee model and last public data fault on the [Futures page](http://127.0.0.1:5173/futures). The observed catalogue denies execution enrollment.

Let the timer reach **SAFE TO EXIT** and confirm no entries, positions, reserves, fees or funded P&L. Use **Stop New Entries** if available RAM drops below **1.5 GiB**, sampled host CPU stays above **85% for 10 seconds**, or the operator notices significant lag. Report any recovery state before closing. Press Enter in the original launch terminal to release the listener and SQLite writer. Reconcile the same ledger after closing. Public observation cannot establish liquidation-price or bracket parity when current applicable bracket evidence is unavailable. [Resource Stop evidence](TESTING_AND_ACCEPTANCE.md#xautusdt-supervised-observation-outcome)

### Refresh a capital-screened observation

Run the explicit public collector once into a new ignored Development folder. It batches exchange information, top of book, 24-hour ticker and mark with indicative funding across the market. It reviews closed candles for at most three preliminary matches. Each assessment uses the shared lot grid, market minimum, a 20 USDT budget at **1×**, a 50 USDT gross ceiling, both taker fees, one adverse funding estimate and a 1% adverse move plus spread. The stressed-loss bound is 0.50 USDT. The shortlist requires adequate best-level size, spread at most 25 bps and at least 10 million USDT 24-hour turnover. It ranks by observed 24-hour range, spread and turnover. Settings allowlists and blocklists, lower budgets, exposure and loss limits apply in the dashboard and at manual Start. The report is an observation shortlist. Actual maintenance margin, liquidation and reviewed strategy performance remain separate.

```powershell
pnpm --config.verify-deps-before-run=false --filter @arbix/market-engine exec node --import tsx src/futures/capture-futures-capital.ts ../../tmp/usdm-reviewed-next
```

Before using the next supervised manifest, check the chosen symbol and current applicable bracket in the existing account-only viewer. Keep the same approved permissions and enter credentials only at the local masked prompts. Select the exact contract on Futures and refresh once. Verify the tier actually covers the minimum modeled notional. A missing response, wrong symbol or expired account view leaves the bracket unverified. Review the component and margin-mode applicability before claiming parity. Never reuse the old BTCUSDT bracket for another product or refresh its timestamp. [Read-only account workflow](BINANCE_READ_ONLY_ACCOUNT.md#prepare-a-credential-locally) · [Binance bracket API](https://developers.binance.com/en/docs/catalog/core-trading-derivatives-trading-usd-s-m-futures/api/rest-api/account)

After account review and verified viewer shutdown, use fresh collector evidence and an unused SQLite path. Verify the current bundle before launch. From a clean shell set the following and launch the stopped observation profile. If the chosen symbol changes, review its own bracket before using it. Wait for the operator's manual Dashboard Start.

```powershell
$inputs = (Resolve-Path '.\tmp\usdm-reviewed-next').Path
$env:ARBIX_SPOT_PAPER = '0'
$env:ARBIX_SPOT_PAPER_AUTOMATION = '0'
$env:ARBIX_FUTURES_PAPER = '1'
$env:ARBIX_FUTURES_PAPER_AUTOMATION = '0'
$env:ARBIX_FUTURES_PAPER_BUDGET = '20'
$env:ARBIX_FUTURES_PAPER_DB = Join-Path $inputs 'futures-observation.sqlite'
$env:ARBIX_FUTURES_PAPER_MANIFEST = Join-Path $inputs 'observation.json'
$env:ARBIX_BINANCE_CATALOGUE_PATH = Join-Path $inputs 'catalogue.json'
$env:ARBIX_FUTURES_FEES = 'standard-estimate'
$env:ARBIX_MARKET_INTELLIGENCE_PUBLIC = '1'
$env:ARBIX_LIVE_TRADING = '0'
$env:ARBIX_BINANCE_ACCOUNT_READ_ONLY = '0'
$env:MAX_SAFETY_CAPITAL_LIMIT = '50'
.\scripts\Start-Arbix.ps1
```

### Public market-data interruption

The Futures runtime records the last sanitized endpoint fault with UTC time, category and HTTP status when available. Markets also shows candle, depth, mark and open-interest diagnostics. Raw responses and credential details are excluded. A flat observation can resample twice on its existing scheduler within a 15-second recovery window for a timeout, network error, stale response or upstream 5xx. Screening and entry admission pause while the runtime lacks fresh evidence. The observation timer continues through the recovery window. A malformed or refused response, exhausted recovery or fault in an execution profile retains the existing latched safety response. The launcher never starts or repeats a session automatically.

## Futures paper and replay fees

The fee resolver prefers a fresh Binance account commission response for the exact contract. Its next choice is a sourced operator estimate for that symbol, followed by the published regular-user estimate when explicitly enabled. Account commission stays **Unavailable** if Binance refuses the read. Credentials and the existing restrictions on combining account access with automation remain in force. Automated paper sessions use the explicitly configured estimate while private account refresh is disabled.

The pinned `binance-usdt-perpetual-regular-v1` schedule uses **0.02% maker** and **0.05% taker** for the model's Binance USDⓈ-M USDT-margined perpetual scope. Binance publishes those rates in the Regular User row of the USDⓈ-M Futures USDT column and illustrates the calculation on BTCUSDT. The model assumes no VIP, BNB, promotion or rebate. Both legs cross executable depth and use the taker fraction. [Binance published fee table](https://www.binance.com/en/vip-institutional-services?tab=trader) · [BTCUSDT fee calculation](https://www.binance.com/en-IA/support/faq/detail/360033544231)

```powershell
$env:ARBIX_FUTURES_FEES = 'standard-estimate'
```

For a sourced per-symbol estimate, set `ARBIX_FUTURES_FEES` to versioned JSON. The shape below illustrates explicit reuse of the published schedule for one symbol. The rates are fractions and all provenance fields are required. Use `standardEstimate: true` to extend the standard fallback to other supported USDT perpetuals. Invalid configuration blocks startup.

```json
{
  "version": 1,
  "standardEstimate": false,
  "overrides": [
    {
      "symbol": "BTCUSDT",
      "kind": "operator-estimate",
      "source": "https://www.binance.com/en/vip-institutional-services?tab=trader",
      "version": "operator-review-v1",
      "maker": "0.0002",
      "taker": "0.0005"
    }
  ]
}
```

Sizing, margin reserve, admission, simulated fills and marked Futures P&L use the selected taker rate. New entries pin the rate and provenance for exits and recovery. Older open positions retain their recorded rate. Marked P&L includes the modeled closing fee. Posted entry and exit trading fees and signed funding remain separately identifiable in paper accounting.

Futures replay pins the selected fee model when the job starts and uses both taker legs and the recorded funding schedule. A legacy Futures tape's inline fees cannot substitute for current fee evidence. The replay is a modeled scenario under the selected rates. Held-out ranking reuses Futures results with the same fee provenance and rate set. A market scenario crossing a funding event requires fresh next-event data and enough reviewed cadence evidence to cover the modeled horizon. It charges adverse estimated funding and gives no credit for favorable funding.

## Start and recovery

Use the canonical launcher after setting the approved environment options. The canonical preview command remains separate and starts in demo mode. [Central application runbook](CENTRAL_APPLICATION_RUNBOOK.md#prepare-and-launch)

```powershell
.\scripts\Start-Arbix.ps1
```

Open the Futures page and verify the stopped state, budget and automation status. Home shows ledger balances and recorded equity when sufficient observations exist. The Futures watchlist exposes configured intents and the latest admission or rejection reason. Use **Start Session** after verifying the joint preflight requirements. Automation requires a current reviewed plan using a versioned research strategy and an eligible catalogue entry. [Futures page](http://127.0.0.1:5173/futures) · [Unified session procedure](TRADING_SESSION_RUNBOOK.md)

**Stop New Entries** blocks admission and keeps market monitoring active during guarded drain. Emergency stop or a financial failure preserves open exposure, isolated collateral, protection and the recovery latch. Use the original manifest and ledgers and select **Reconcile & Drain**. Recovery only reduces retained positions. A funding gap, incompatible lot size or insufficient executable depth leaves the exit pending. Reset requires healthy, flat and stopped ledgers. At **SAFE TO EXIT**, use Enter in the launcher and check the recorded close result.

The paper model uses a reviewed single maintenance bracket, USDT taker fees rounded up to 12 decimal places and the configured funding cadence. It supports sampled partial reduce-only exits and caps simulated liquidation debit to the affected isolated collateral and closing reserve. Exchange insurance, ADL and queue placement are outside the simulation. Large gaps can exceed stressed-loss estimates. Exchange-side protection has fixture evidence only. [Architecture](architecture.md#consolidated-task-1-futures-paper-and-portfolio-risk) · [Live execution evidence boundary](TRADING_SESSION_RUNBOOK.md#live-execution-evidence-boundary)

## Open-position connectivity

The paper protection sampler prioritizes open contracts and retries public depth, mark and rules failures with bounded backoff. Reduce-only protection uses fresh public market data and the position's durable accounting terms. Due funding and financial or persistence errors still require verified resolution. Use **Reconnect & Resume Monitoring** to restore protection after an interrupted session. Use **Reconcile and Drain** with confirmation when intending to close the retained positions. Keep the launcher open during monitoring and drain. Live execution remains locked. Any future live rollout requires accepted exchange-native stop and target protection with reconciliation.
