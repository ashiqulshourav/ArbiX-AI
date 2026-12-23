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
- Each `plans` record contains a unique `id`, `symbol`, `side` (`LONG` or `SHORT`), `strategy`, decimal strings `entry`, `stop`, `takeProfit`, `notional`, `stressBps` and `maxFundingRate`, and integer `maxHoldingMs`. The runtime supports one plan per contract and one open position per contract. A LONG intent sets a maximum entry price and a SHORT sets a minimum entry price. A partial IOC settles its filled portion and consumes the intent ID.
- `requestedTier` defaults to `NORMAL`. A plan needs `evidence` with a review `version`, `observedAt`, a decimal-string `takerFee` used by the review, and `backtest`, `outOfSample` and `paper` records containing `samples` and decimal-string `netAfterCosts`. Missing, stale or insufficient evidence blocks entry. The reviewed `takerFee` must match the selected rate. `HIGH` also requires a separately approved `highApproval` with `id`, `instrumentId`, `strategyId`, `policyVersion` and `expiresAt`. Runtime still chooses the lowest leverage that qualifies.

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

**Stop New Entries** blocks admission and keeps market monitoring active during guarded drain. Emergency stop or a failed drain preserves open exposure, isolated collateral, protection and the recovery latch. Use the original manifest and ledgers, refresh expired reviewed terms and select **Reconcile and Drain**. Recovery only reduces retained positions. A funding gap, incompatible lot size or insufficient executable depth leaves the exit pending. Reset requires healthy, flat and stopped ledgers. At **SAFE TO EXIT**, use Enter in the launcher and check the recorded close result.

The paper model uses a reviewed single maintenance bracket, USDT taker fees rounded up to 12 decimal places and the configured funding cadence. It supports sampled partial reduce-only exits and caps simulated liquidation debit to the affected isolated collateral and closing reserve. Exchange insurance, ADL and queue placement are outside the simulation. Large gaps can exceed stressed-loss estimates. Exchange-side protection has fixture evidence only. [Architecture](architecture.md#consolidated-task-1-futures-paper-and-portfolio-risk) · [Live execution evidence boundary](TRADING_SESSION_RUNBOOK.md#live-execution-evidence-boundary)
