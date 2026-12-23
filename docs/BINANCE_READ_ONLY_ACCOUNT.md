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

Keep the trading session **STOPPED**. Open [Spot](http://127.0.0.1:5173/spot) and click **Refresh Binance account** once. Leave **Symbol for fees** blank for a balance and account-default commission check. Wait for the refresh to finish and allow the shared cooldown before checking the other product. Open [Futures](http://127.0.0.1:5173/futures), confirm the contract field shows `BTCUSDT` or select another current USDⓈ-M USDT contract, then click **Refresh Binance account** once. Confirm the commission and leverage bracket headings both name the selected contract. Returned tables are open by default in the updated dashboard. [Settings](http://127.0.0.1:5173/settings) refreshes balances only. Close with Enter in the original launcher. The fixture preview, guarded BTC, shadow research and packaged Production profiles disable account reads.

## Interpret the results

- Spot shows the returned asset quantities, including available, locked and total. Read-only balance normalization accepts Binance-listed non-ASCII asset names. Duplicate or invalid balance rows still fail validation. The service displays account commission defaults and, when requested and supported, the symbol's standard, special, tax and discount components. Actual fill fees depend on execution and available discount assets. [Binance Spot account and commission](https://developers.binance.com/en/docs/catalog/core-trading-spot-trading/api/rest-api/account) · [Binance listing example](https://www.binance.com/en/support/announcement/detail/51881f9d018242ce80bed6ce015de2a7)
- Futures shows the exchange-reported wallet, margin fields and active positions. The refresh requests the selected contract through signed `GET /fapi/v1/commissionRate` and `GET /fapi/v1/leverageBracket`. Each result must match that contract. A refused or malformed optional response leaves that item unavailable while a valid wallet can remain fresh. Rates come from the account response only. Keep trading permission off if Binance refuses a read. Allocation requires verified single-asset mode and separate USDT availability. [Binance USDⓈ-M account API](https://developers.binance.com/en/docs/catalog/core-trading-derivatives-trading-usd-s-m-futures/api/rest-api/account)
- An account snapshot expires after 60 seconds. Manual refresh has one shared 15-second cooldown and at most five requests per product refresh. An exchange rate limit skips remaining optional reads and extends the cooldown using the numeric `Retry-After` header when present, with a 60-second local fallback. There are no automatic retries. Permission failure clears both cached products. A product read failure can retain a stale display for that product, with allocation validation disabled.
- Balance and margin fields render as exact decimal strings. Spot shows available, locked and total, including holdings that consist entirely of a locked amount or dust. Use **Show zero-balance assets** to include zero rows. Futures lists reported asset availability, wallet total and initial margin where supplied. Initial margin is a separate reported field. The Futures toggle includes assets with both wallet balance and initial margin equal to zero. The per-asset table has no role in allocation validation.
- A Spot snapshot can be fresh even when Binance omitted account-default commission or its fee fields failed validation. The missing or invalid state is explicit. Futures reports wallet, rates and brackets separately. Check the selected contract and the observed time before using account figures. A stale snapshot retains its observed account evidence and requires a refresh before any new allocation. Only Binance account response rates populate the commission table.

## Diagnose a failed refresh

- **Local account cooldown** means the dashboard request was blocked locally before contacting Binance. Wait for the displayed interval. A Binance HTTP 429 or 418 is an exchange rate limit. Wait for it to clear.
- **Permission check** means Binance could not verify that the key is read-only. **Account read failed after the read-only permission check passed** means the balance endpoint or its response validation failed. The diagnostic distinguishes request, HTTP, unreadable response and account schema failures. Only bounded numeric HTTP status and Binance error code, when available, plus fixed guidance are displayed.
- For Binance code `-1021`, sync Windows time and retry manually after cooldown. For `-2015`, confirm the dedicated key and its reading permission in Binance API Management. If Binance IP restrictions are enabled, verify the PC's current public egress matches the allowlist. Code `-2015` groups several causes, so the code alone cannot identify which check failed. Code `-1022` directs you to verify the local HMAC key and secret pairing at the masked prompts.
- If assistance is needed, share only the product, failing stage, HTTP status and numeric Binance code. Keep credentials, signatures, IP addresses, signed URLs, raw response bodies and account data local. [Binance signed request timing](https://developers.binance.com/en/docs/products/spot/rest-api#timing-security) · [Binance Spot error codes](https://developers.binance.com/en/docs/products/spot/errors)

## Validate and save planning allocations

Run a **normal, stopped Development paper profile with both automation flags off** and the same `-BinanceAccountReadOnly` switch when you need durable allocation settings. Use the existing selected paper profile and ledger procedure. Saving requires a healthy, flat session and the current policy revision. Account-only inspection opens no paper ledger and provides no policy writer. [Development paper procedure](TRADING_SESSION_RUNBOOK.md#development-operator-paper-policy)

In **Settings**, refresh the corresponding account and enter the desired **Binance planning allocation** under the separate allocation section. A new or changed amount must fit fresh server-verified Spot free USDT or Futures available USDT. The combined planning values are limited by the configured paper ceiling, at most USD 50 for this Development workflow. An already-saved amount remains an audited planning value after its evidence expires. Clear an allocation by leaving its field empty. The existing paper budget fields continue to use simulated ledger balances. A planning allocation moves no capital, confers no buying power and has no path to the executor.

## Live-trading blockers

Live execution remains build-locked. Independent supervised paper acceptance, production credential handling, private event reconciliation, exchange-side protection and disconnect recovery acceptance, and explicit live authorization remain separate gates. Cached Development evidence confirmed Spot account-default commission and BTCUSDT Futures commission and brackets. The snapshots had expired by inspection. A current allocation still requires a fresh read, and the precision display awaits browser review at the next authorized bundle preparation. [Acceptance evidence](TESTING_AND_ACCEPTANCE.md#account-precision-and-commission-audit)
