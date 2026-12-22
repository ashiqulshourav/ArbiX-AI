# Binance USDⓈ-M Futures paper profile

Use the existing Development launcher and a separately reviewed paper manifest. The profile is implemented and verified with mocked market responses and temporary SQLite ledgers. Supervised public-data operation, fee and bracket parity, browser review and performance acceptance remain pending. [Testing and acceptance](TESTING_AND_ACCEPTANCE.md#consolidated-task-1-binance-futures-paper-and-portfolio-risk)

## Configuration

| Environment variable | Purpose |
| --- | --- |
| `ARBIX_FUTURES_PAPER` | Set to `1` to open the configured Futures paper ledger. Default is `0`. |
| `ARBIX_FUTURES_PAPER_AUTOMATION` | Set to `1` only for an approved paper session. Default is `0`. Start still requires operator action. |
| `ARBIX_FUTURES_PAPER_DB` | File-backed Development ledger. Use a dedicated path outside the Spot and historical arbitrage ledgers. |
| `ARBIX_FUTURES_PAPER_BUDGET` | Explicit positive Futures allocation in USDT. The ledger must reopen with its original budget. |
| `ARBIX_FUTURES_PAPER_MANIFEST` | File path for the reviewed JSON described below. Keep this file in local Development state. |
| `ARBIX_SPOT_PAPER_BUDGET` | Explicit Spot allocation when using both profiles. A previously initialized Spot ledger must match its original budget. Use a separately approved fresh ledger to test a different allocation. |
| `MAX_SAFETY_CAPITAL_LIMIT` | Defaults to 50. A lower ceiling is accepted. Spot plus Futures budgets and gross admission cannot exceed it. |
| `ARBIX_PAPER_CORRELATED_LIMIT` | Optional lower aggregate exposure limit. The current model treats all Binance crypto exposures as fully correlated and adds their gross values. |
| `ARBIX_PAPER_MAX_LOSS` | Defaults to 2 USDT with a configurable maximum of 5. Applies to observed portfolio drawdown and unspent stressed-loss allowance. |

The manifest root has `version: 1`, `terms` and `plans` arrays. It carries reviewed paper assumptions and validation evidence. Keep credentials and private account responses outside it.

- Each `terms` record contains `symbol`, `source`, `observedAt` in UTC epoch milliseconds, and reviewed quote-fee `fee`, maintenance rate `maintenance`, `maxLeverage`, bracket boundary `maxNotional`, and `fundingIntervalHours`. Rates and notionals are decimal strings. Supply evidence for every retained contract. Terms older than 24 hours require review. Binance publishes current instrument filters and settled funding publicly. Its account-specific notional and leverage bracket endpoint is classified as USER_DATA. The paper runtime uses only the reviewed local bracket assumption and unsigned market data. [Public market data](https://developers.binance.com/en/docs/catalog/core-trading-derivatives-trading-usd-s-m-futures/api/rest-api/market-data) · [Notional and leverage brackets](https://developers.binance.com/en/docs/catalog/core-trading-derivatives-trading-usd-s-m-futures/api/rest-api/account#notional-and-leverage-brackets-user_data)
- Each `plans` record contains a unique `id`, `symbol`, `side` (`LONG` or `SHORT`), `strategy`, decimal strings `entry`, `stop`, `takeProfit`, `notional`, `stressBps` and `maxFundingRate`, and integer `maxHoldingMs`. The runtime supports one plan per contract and one open position per contract. A LONG intent sets a maximum entry price and a SHORT sets a minimum entry price. A partial IOC settles its filled portion and consumes the intent ID.
- `requestedTier` defaults to `NORMAL`. A plan needs `evidence` with a review `version`, `observedAt`, and `backtest`, `outOfSample` and `paper` records containing `samples` and decimal-string `netAfterCosts`. Missing, stale or insufficient evidence blocks entry. `HIGH` also requires a separately approved `highApproval` with `id`, `instrumentId`, `strategyId`, `policyVersion` and `expiresAt`. Runtime still chooses the lowest leverage that qualifies.

## Start and recovery

Use the canonical launcher after setting the approved environment options. The canonical preview command remains separate and starts in demo mode. [Central application runbook](CENTRAL_APPLICATION_RUNBOOK.md#prepare-and-launch)

```powershell
.\scripts\Start-Arbix.ps1
```

Open the Futures page and verify the stopped state, budget and automation status. Home shows ledger balances and recorded equity when sufficient observations exist. The Futures watchlist exposes configured intents and the latest admission or rejection reason. Use **Start Session** after verifying the joint preflight requirements. Automation requires a current reviewed plan using a versioned research strategy and an eligible catalogue entry. [Futures page](http://127.0.0.1:5173/futures) · [Unified session procedure](TRADING_SESSION_RUNBOOK.md)

**Stop New Entries** blocks admission and keeps market monitoring active during guarded drain. Emergency stop or a failed drain preserves open exposure, isolated collateral, protection and the recovery latch. Use the original manifest and ledgers, refresh expired reviewed terms and select **Reconcile and Drain**. Recovery only reduces retained positions. A funding gap, incompatible lot size or insufficient executable depth leaves the exit pending. Reset requires healthy, flat and stopped ledgers. At **SAFE TO EXIT**, use Enter in the launcher and check the recorded close result.

The paper model uses a reviewed single maintenance bracket, quote taker fees rounded to 12 decimal places and the configured funding cadence. It supports sampled partial reduce-only exits and caps simulated liquidation debit to the affected isolated collateral and closing reserve. Exchange insurance, ADL and queue placement are outside the simulation. Large gaps can exceed stressed-loss estimates. Exchange-side protection has fixture evidence only. [Architecture](architecture.md#consolidated-task-1-futures-paper-and-portfolio-risk) · [Live execution evidence boundary](TRADING_SESSION_RUNBOOK.md#live-execution-evidence-boundary)
