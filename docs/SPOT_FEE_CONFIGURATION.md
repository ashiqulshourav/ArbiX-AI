# Spot paper fee configuration

The ordinary Binance Spot profile uses the built-in estimate for BTC/USDT and ETH/USDT or explicitly configured records for the symbols in scope. Continuous guarded Spot research additionally supports estimating fees for ordinary eligible Binance USDT Spot pairs. Invalid configuration fails startup. Futures fees, funding and margin use a separate profile. [Spot operator setup](../README.md#binance-spot-paper-profile) · [Futures profile](FUTURES_PAPER_RUNBOOK.md)

## Published estimates and account evidence

The built-in regular Binance Spot estimate uses maker and taker rates of 0.10%. Pair, account, region, promotions and fee discounts can change the applicable rates. The regular received-asset model charges base on buys and quote on sells. Explicit paper rows can also represent quote debits on buys or base debits on sells. Fee assets in this profile are `base` and `quote`. Leave an ambiguous rate or denomination unconfigured. Third-asset fees, contingent discounts, rebates and voucher offsets are outside this paper configuration. [Binance published fee schedule](https://www.binance.com/en/fee/trading) · [Binance commission FAQ](https://developers.binance.com/en/docs/products/spot/faqs/commission_faq)

In continuous guarded research, `standard-estimate` applies the published regular rate to qualifying USDT crypto pairs with current Spot rules and liquidity evidence. It assumes no BNB discount, promotion, account-specific rate or tax credit. Known fiat, stablecoin, metal-backed and leveraged-token bases are excluded from the fallback. Use the versioned JSON object below to exclude a symbol with special, higher or uncertain fees and supply up to 24 explicitly sourced overrides. An excluded pair stays excluded. A reviewed override may provide a supported rate for an otherwise excluded base if the exact pair is kept out of the explicit exclusion list. The ordinary paper profile continues to accept the existing JSON array without broad fallback.

```json
{ "version": 1, "standardEstimate": true, "exclude": ["EXAMPLE/USDT"], "overrides": [] }
```

The separate Development reader can display Binance account commission defaults and symbol-specific components with an explicitly authorized read-only key. Those read results do not update the paper fee rows. Keep verified paper fee evidence scoped to symbol and side and record the source, version and time. [Read-only account setup](BINANCE_READ_ONLY_ACCOUNT.md)

## Configure a launch

To select the published regular estimate explicitly, set this in the launcher terminal before using the [Binance Spot paper profile](../README.md#binance-spot-paper-profile).

```powershell
$env:ARBIX_SPOT_FEES = 'standard-estimate'
```

Alternatively, set the variable to a JSON array with up to 24 unique Binance pair rows. The example below is a single estimated row. Include a row for each enrolled pair when using an array. Unlisted entries have no fallback.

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

Paper fills use the taker fields. Fee precision is explicit per side and the simulator rounds cumulative charges upward in the charged asset, subtracting prior committed fees on partial fills. The standard estimate uses eight decimals as a paper assumption. Spot position records preserve their fee configuration for recovery. The separate historical and forward research estimator uses quote-valued fee assumptions for comparable replay. [Spot architecture](architecture.md#binance-spot-paper-phase-2) · [Research fees](RESEARCH_WORKSPACE.md#isolated-ethusdt-shadow-research)
