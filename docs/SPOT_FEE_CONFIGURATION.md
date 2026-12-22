# Spot paper fee configuration

The [current Binance Spot paper profile](../README.md#binance-spot-paper-profile) uses the Binance rows for BTC/USDT and ETH/USDT. Set `ARBIX_SPOT_FEES=standard-estimate` explicitly to use the published regular estimate, or provide configured rows for the symbols in scope. The Spot profile enrolls only symbols with a valid matching row. Invalid configuration fails startup. The estimate and fee asset are paper inputs. Futures fees, funding and margin have no financial integration at present.

The shared parser still supports Binance and Bybit rows for the archived PAPER-03 workflow. The Bybit schedules and multi-venue settlement details below preserve that historical context. [Archived procedure](PAPER_03_OPERATOR_RUN.md)

## Published schedules and account evidence

| Venue | Published regular maker / taker | When the account may differ |
| --- | --- | --- |
| Binance | 0.10% / 0.10% | VIP tiers use trading volume and BNB holdings. The published 25% BNB reduction applies under the account and symbol settings and with eligible BNB payment. Symbol promotions, buyer and seller components, taxes and special commissions can change the result. [Spot schedule](https://www.binance.com/en/fee/trading) · [Promotion list](https://www.binance.com/en/fee/tradingPromote) · [Commission calculation](https://developers.binance.com/en/docs/products/spot/faqs/commission_faq) |
| Bybit | 0.10% / 0.10% for VIP 0 crypto-to-crypto spot | VIP can depend on assets or volume. Region, special trading zones, promotions and account programs can change rates. The optional MNT payment discount has eligibility exclusions, including API orders. [Fee structure](https://www.bybit.com/en/help-center/article/Trading-Fee-Structure) · [Spot fees](https://www.bybit.com/en/help-center/article/Bybit-Spot-Fees-Explained) · [MNT conditions](https://www.bybit.com/en/fee/spot/pro) |

For regular received-asset payment on either pair and venue, buys deduct BTC or ETH from base received and sells deduct USDT from proceeds. Paper configuration can also represent a confirmed quote debit on buys or a base debit on sells. The supported denominations are `base` and `quote`. Leave an ambiguous rate or fee asset unconfigured. BNB, MNT, rebates, contingent fee payment and voucher offsets are outside this configuration. [Binance commission examples](https://developers.binance.com/en/docs/products/spot/faqs/commission_faq) · [Bybit spot fee examples](https://www.bybit.com/en/help-center/article/Bybit-Spot-Fees-Explained)

The public schedules establish regular estimates for BTC/USDT and ETH/USDT. Account, pair and region determine whether these estimates apply. For each venue and symbol, confirm the effective maker and taker rates, buy and sell denominations and applicable conditions through the operator's signed-in fee pages or existing account statements. On Binance, use the applicable maker/taker and buyer/seller components, plus any documented tax and special components, to determine the effective side-specific rates. No account was accessed and no personal rate was verified in this implementation. [Binance commission FAQ](https://developers.binance.com/en/docs/products/spot/faqs/commission_faq) · [Bybit My Fee Rate guidance](https://www.bybit.com/en/help-center/article/Trading-Fee-Structure)

ArbiX requires no credentials. A separately approved external verification could use Binance's signed `GET /api/v3/account/commission?symbol=BTCUSDT` or `ETHUSDT` with read access for `USER_DATA`, or Bybit's signed `GET /v5/account/fee-rate?category=spot&symbol=BTCUSDT` or `ETHUSDT` with a read-only account key. Use the smallest applicable read scope and leave trading, transfers and withdrawals disabled. Use the signed-in fee page if a read-only key cannot perform the query. Keep keys, signatures, account identifiers and raw account responses out of ArbiX configuration, transcripts, source control and chat. [Binance commission endpoint](https://developers.binance.com/docs/binance-spot-api-docs/rest-api/account-endpoints#query-commission-rates-user_data) · [Binance request security](https://developers.binance.com/docs/binance-spot-api-docs/rest-api/request-security) · [Bybit fee endpoint](https://bybit-exchange.github.io/docs/v5/account/fee-rate) · [Bybit key permissions](https://bybit-exchange.github.io/docs/v5/user/apikey-info)

## Configure a launch

To select the published regular estimate explicitly, set this in the launcher terminal before using the [Binance Spot paper profile](../README.md#binance-spot-paper-profile).

```powershell
$env:ARBIX_SPOT_FEES = 'standard-estimate'
```

Alternatively, set the variable to a JSON array of up to four unique venue/pair entries. The example below is a single estimated row. Include a row for each required venue and pair. Unlisted entries have no fallback.

```json
[
  {
    "venue": "binance",
    "symbol": "BTC/USDT",
    "status": "estimated",
    "source": "Binance published regular spot schedule",
    "version": "regular-spot-v1",
    "observedAt": null,
    "buy": { "maker": "0.001", "taker": "0.001", "asset": "base", "decimals": 8 },
    "sell": { "maker": "0.001", "taker": "0.001", "asset": "quote", "decimals": 8 }
  }
]
```

Load a local data-only file from the repository root with the command below.

```powershell
$env:ARBIX_SPOT_FEES = Get-Content -Raw -LiteralPath '.\tmp\spot-fees.local.json'
```

Rates are decimal fractions as strings with up to 12 decimal places. Use `account-verified` only if the operator checked the effective rates and their conditions. Supply a non-sensitive source label, a version and an ISO UTC observation time. The monitor labels this as operator-attested evidence. It displays the selected fee rows and observation time with no automatic lookup. Review the evidence when fees, tier, region or promotion change.

Paper fills use the taker fields. Fee precision is explicit per side and the simulator rounds cumulative charges upward in the charged asset, subtracting prior committed fees on partial fills. The standard estimate uses eight decimals. This rounding policy is a paper assumption. Funding uses the actual modeled debit on each leg and additionally checks the existing paired exposure bound. Paper settlement reconciles simulated fills and keeps estimated opportunity P&L separate. Each admitted cycle stores its fee snapshot in the existing SQLite execution context. Recovery uses those rates and denominations when a later launch changes the fee selection. Earlier cycles and the versioned historical research tools retain their original fee assumptions. [Architecture](ARCHITECTURE.md) · [Focused evidence](TESTING_AND_ACCEPTANCE.md#explicit-binance-and-bybit-spot-fees)
