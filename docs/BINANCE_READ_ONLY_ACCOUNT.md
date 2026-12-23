# Binance read-only account review

ArbiX uses signed HTTPS GETs from the Development API on the canonical loopback launcher. Spot, USDⓈ-M Futures and the paper ledgers remain separate. A successful account read grants no execution eligibility. Private refresh is manual, and normal dashboard polling reads no private Binance data.

## Prepare a credential locally

1. In Binance API Management, create a dedicated **system-generated HMAC** key. Keep **Enable Reading** on. Keep Spot and Margin Trading, Futures trading, FIX trading, Options, Portfolio Margin Trading, withdrawals, internal transfers and universal transfers off. Apply Binance's IP restriction to your trusted public egress IP as appropriate. Use a separate key from any existing trading integrations. ArbiX checks the API key's permissions through Binance's signed `apiRestrictions` endpoint before every refresh. [Binance API key permissions](https://developers.binance.com/en/docs/catalog/core-trading-wallet/api/rest-api/account)
2. Keep the key and secret in your local credential manager. Enter them only at the masked local PowerShell prompts. Exclude them from chat, command arguments, `.env` files, source control and transcripts. The launcher passes credentials in the child process environment for startup. Node clears both variables and holds the API key and the HMAC key in process memory. The launcher clears its temporary variables on exit. Local processes under the same user or an administrator may be able to inspect process memory. Use this mode on a trusted PC and close the launcher when finished.
3. Close any existing preview through its original launcher and verify the current dashboard bundle. If verification reports stale artifacts, prepare the bundle once and verify it again. [Canonical bundle procedure](CENTRAL_APPLICATION_RUNBOOK.md#prepare-and-launch)

From a clean Windows PowerShell at the Development checkout root, for account inspection alone, run:

```powershell
$env:ARBIX_SPOT_PAPER = '0'
$env:ARBIX_FUTURES_PAPER = '0'
$env:ARBIX_SPOT_PAPER_AUTOMATION = '0'
$env:ARBIX_FUTURES_PAPER_AUTOMATION = '0'
$env:ARBIX_LIVE_TRADING = '0'
$env:ARBIX_MARKET_INTELLIGENCE_PUBLIC = '0'
Remove-Item Env:ARBIX_READ_ONLY_PREVIEW, Env:ARBIX_GUARDED_SPOT_RESEARCH_DIR, Env:ARBIX_RESEARCH_SHADOW_DIR -ErrorAction SilentlyContinue
.\scripts\Start-Arbix.ps1 -BinanceAccountReadOnly
```

Open [Spot](http://127.0.0.1:5173/spot), [Futures](http://127.0.0.1:5173/futures) or [Settings](http://127.0.0.1:5173/settings). Use **Refresh Binance account** for the product you want. The Spot and Futures pages accept an optional USDT symbol such as `BTCUSDT` for symbol-specific evidence. Keep the existing trading session STOPPED. Close with Enter in the original launcher. The fixture preview, guarded BTC, shadow research and packaged Production profiles disable account reads.

## Interpret the results

- Spot shows the returned asset quantities, including available, locked and total. The service displays account commission defaults and, when requested and supported, the symbol's standard, special, tax and discount components. Discount flags describe the configured terms. Actual fill fees depend on execution and available discount assets. [Binance Spot account and commission](https://developers.binance.com/en/docs/catalog/core-trading-spot-trading/api/rest-api/account)
- Futures shows the exchange-reported wallet, margin fields and active positions. Commission and leverage bracket reads are optional and scoped to one symbol. Binance may refuse these endpoints, or all USDⓈ-M account reads, for a key with Futures trading disabled. Leave the permission off. A successful Spot read remains independent. Multi-asset or unknown margin mode can be displayed with the stated unit. Allocation requires verified single-asset mode and separate USDT availability. [Binance USDⓈ-M account API](https://developers.binance.com/en/docs/catalog/core-trading-derivatives-trading-usd-s-m-futures/api/rest-api/account)
- An account snapshot expires after 60 seconds. Manual refresh has one shared 15-second cooldown, no automatic retry and at most five requests per product refresh. Permission failure clears both cached products. A product read failure can retain a stale display for that product, with allocation validation disabled. Credentials, account IDs, raw exchange errors and response bodies stay out of the UI and persisted records.

## Validate and save planning allocations

Run a **normal, stopped Development paper profile with both automation flags off** and the same `-BinanceAccountReadOnly` switch when you need durable allocation settings. Use the existing selected paper profile and ledger procedure. Saving requires a healthy, flat session and the current policy revision. Account-only inspection opens no paper ledger and provides no policy writer. [Development paper procedure](TRADING_SESSION_RUNBOOK.md#development-operator-paper-policy)

In **Settings**, refresh the corresponding account and enter the desired **Binance planning allocation** under the separate allocation section. A new or changed amount must fit fresh server-verified Spot free USDT or Futures available USDT. The combined planning values are limited by the configured paper ceiling, at most USD 50 for this Development workflow. An already-saved amount remains an audited planning value after its evidence expires. Clear an allocation by leaving its field empty. The existing paper budget fields continue to use simulated ledger balances. A planning allocation moves no capital, confers no buying power and has no path to the executor.

## Live-trading blockers

Live execution remains build-locked. Independent supervised paper acceptance, production credential handling, private event reconciliation, exchange-side protection and disconnect recovery acceptance, and explicit live authorization remain separate gates. Account access with an actual operator key still needs a supervised read-only check. The implementation evidence uses fixtures. [Acceptance evidence](TESTING_AND_ACCEPTANCE.md#binance-read-only-account-connectivity)
