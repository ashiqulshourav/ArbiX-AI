import { Decimal } from "decimal.js";
import type { SpotMarket } from "./market-discovery.js";

/** Evidence from a reviewed instrument-specific source supplied by the offline caller. */
export interface OkxSpotRuleEvidence {
  readonly instrument: string;
  readonly source: string;
  readonly version: string;
  readonly observedAt: number;
  readonly minimumMarketNotional: { readonly asset: string; readonly amount: string };
  readonly maximumMarketSizeAsset?: string;
}

const evidenceMaxAgeMs = 300_000;
const decimalText = /^(?:\d+(?:\.\d+)?|\.\d+)$/;

function positiveDecimal(value: unknown): string | undefined {
  if (typeof value !== "string" || !decimalText.test(value) || !new Decimal(value).gt(0)) return undefined;
  return value;
}

export function normalizeOkxSpotInstrument(row: unknown, evidence?: OkxSpotRuleEvidence, now = Date.now()): SpotMarket | undefined {
  if (!row || typeof row !== "object") return undefined;
  const { instId, instType, state, baseCcy, quoteCcy, tickSz, lotSz, minSz, maxMktSz } = row as Record<string, unknown>;
  if (state !== "live" || (instType !== undefined && instType !== "SPOT") || typeof baseCcy !== "string" ||
      typeof quoteCcy !== "string" || !baseCcy || !quoteCcy || instId !== `${baseCcy}-${quoteCcy}`) return undefined;

  const market: SpotMarket = { exchange: "okx", symbol: `${baseCcy}/${quoteCcy}`, exchangeSymbol: instId,
    baseAsset: baseCcy, quoteAsset: quoteCcy, priceTickSize: positiveDecimal(tickSz),
    quantityStepSize: positiveDecimal(lotSz), minQuantity: positiveDecimal(minSz) };
  if (instType !== "SPOT" || !market.priceTickSize || !market.quantityStepSize || !market.minQuantity ||
      evidence?.instrument !== instId || typeof evidence.source !== "string" || !evidence.source.trim() ||
      typeof evidence.version !== "string" || !evidence.version.trim() ||
      !Number.isFinite(now) || !Number.isSafeInteger(evidence.observedAt) || evidence.observedAt <= 0 ||
      evidence.observedAt > now || now - evidence.observedAt >= evidenceMaxAgeMs) return market;

  const minimum = evidence.minimumMarketNotional;
  const minNotional = minimum?.asset === quoteCcy ? positiveDecimal(minimum.amount) : undefined;
  if (!minNotional) return market;

  let marketMaxQuantity: string | undefined;
  let maxNotional: string | undefined;
  if (maxMktSz !== undefined && maxMktSz !== "") {
    const maximum = positiveDecimal(maxMktSz);
    if (!maximum) return market;
    if (evidence.maximumMarketSizeAsset === baseCcy) marketMaxQuantity = maximum;
    else if (evidence.maximumMarketSizeAsset === quoteCcy) maxNotional = maximum;
    else return market;
    if ((marketMaxQuantity && new Decimal(marketMaxQuantity).lt(market.minQuantity)) ||
        (maxNotional && new Decimal(maxNotional).lt(minNotional))) return market;
  } else if (evidence.maximumMarketSizeAsset !== undefined) {
    return market;
  }
  return { ...market, minNotional, ...(marketMaxQuantity && { marketMaxQuantity }), ...(maxNotional && { maxNotional }),
    okxRuleEvidence: Object.freeze({ source: evidence.source, version: evidence.version, observedAt: evidence.observedAt }) };
}

export function isOkxRuleEvidenceCurrent(evidence: NonNullable<SpotMarket["okxRuleEvidence"]>, now = Date.now()): boolean {
  return Number.isSafeInteger(evidence.observedAt) && now >= evidence.observedAt && now - evidence.observedAt < evidenceMaxAgeMs;
}
