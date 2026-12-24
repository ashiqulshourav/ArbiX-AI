import { futuresCapitalScreen } from "./futures-capital-screen.js";
import { Decimal } from "decimal.js";
import {
  BINANCE_CATALOGUE_PAGE_SIZE, BINANCE_CATALOGUE_SEARCH_LIMIT, binanceInstrumentId,
  type BinanceCatalogueInstrument, type BinanceCataloguePage, type BinanceCatalogueQuery,
  type BinanceCatalogueReason, type TerminalProduct,
} from "../../../../packages/shared-types/src/index.js";
import { appliesToMarket, getBinanceFilter, type BinanceFilter } from "./market-discovery.js";
import { MARKET_METADATA_MAX_AGE_MS } from "./market-rule-metadata.js";
import { futuresFeeLabel, usableFuturesFee, type FuturesFeeResolver } from "../config/futures-fees.js";

const products = ["spot", "usdm"] as const;
type RecordValue = Record<string, unknown>;
type Snapshot = { observedAt: number; symbols: unknown[] };
type Entry = {
  instrument: BinanceCatalogueInstrument;
  search: string;
  liquidityAt: number | null;
};

function record(value: unknown): RecordValue | undefined {
  return value && typeof value === "object" && !Array.isArray(value) ? value as RecordValue : undefined;
}

function timestamp(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0 && value <= 8.64e15;
}

function text(value: unknown, max = 64): string | null {
  return typeof value === "string" && value.trim() && value.length <= max ? value : null;
}

function decimal(value: unknown): Decimal | null {
  return typeof value === "string" && /^\d{1,30}(?:\.\d{1,30})?$/.test(value) ? new Decimal(value) : null;
}

function positive(value: unknown): string | null {
  const parsed = decimal(value);
  return parsed?.gt(0) ? parsed.toFixed() : null;
}

function boundsInvalid(min: string | null, max: string | null): boolean {
  return min !== null && max !== null && new Decimal(min).gt(max);
}

function marketFlag(value: unknown): boolean {
  return value === true || value === false || value === "true" || value === "false";
}

function normalizeRules(product: TerminalProduct, input: unknown, reasons: BinanceCatalogueReason[]): BinanceCatalogueInstrument["rules"] {
  const filters = Array.isArray(input) ? input.flatMap((value) => {
    const row = record(value);
    return typeof row?.filterType === "string" ? [row as unknown as BinanceFilter] : [];
  }) : [];
  const unique = (name: string) => {
    const first = getBinanceFilter(filters, name);
    return first && filters.filter((item) => item.filterType === name).length === 1 ? first : undefined;
  };
  const price = unique("PRICE_FILTER");
  const lot = unique("LOT_SIZE");
  const market = unique("MARKET_LOT_SIZE");
  const min = unique("MIN_NOTIONAL");
  const range = unique("NOTIONAL");
  const priceTick = positive(price?.tickSize);
  const minPrice = positive(price?.minPrice);
  const maxPrice = positive(price?.maxPrice);
  const quantityStep = positive(lot?.stepSize);
  const minQuantity = positive(lot?.minQty);
  const maxQuantity = positive(lot?.maxQty);
  const marketQuantityStep = positive(market?.stepSize);
  const marketMinQuantity = positive(market?.minQty);
  const marketMaxQuantity = positive(market?.maxQty);

  if (!priceTick || !decimal(price?.minPrice) || !decimal(price?.maxPrice)) reasons.push("price-filter-unavailable");
  if (!quantityStep || !minQuantity || !maxQuantity) reasons.push("quantity-filter-unavailable");
  // Spot can explicitly disable an individual MARKET_LOT_SIZE field with zero. An absent field is unknown.
  if (!decimal(market?.stepSize) || !decimal(market?.minQty) || !decimal(market?.maxQty) ||
      product === "usdm" && (!marketQuantityStep || !marketMinQuantity || !marketMaxQuantity)) {
    reasons.push("market-lot-filter-unavailable");
  }

  let marketMinNotional: string | null = null;
  let marketMaxNotional: string | null = null;
  if (product === "usdm") {
    marketMinNotional = positive(min?.notional);
  } else {
    const rangeMin = appliesToMarket(range?.applyMinToMarket) ? positive(range?.minNotional) : null;
    const singleMin = appliesToMarket(min?.applyToMarket) ? positive(min?.minNotional) : null;
    marketMaxNotional = appliesToMarket(range?.applyMaxToMarket) ? positive(range?.maxNotional) : null;
    marketMinNotional = rangeMin && singleMin ? Decimal.max(rangeMin, singleMin).toFixed() : rangeMin ?? singleMin;
    if (filters.some(({ filterType }) => filterType === "MIN_NOTIONAL") && (!min || !marketFlag(min.applyToMarket) ||
        appliesToMarket(min.applyToMarket) && !singleMin) ||
        filters.some(({ filterType }) => filterType === "NOTIONAL") && (!range || !marketFlag(range.applyMinToMarket) ||
          !marketFlag(range.applyMaxToMarket) || appliesToMarket(range.applyMinToMarket) && !rangeMin ||
          appliesToMarket(range.applyMaxToMarket) && !marketMaxNotional)) marketMinNotional = null;
  }
  if (!marketMinNotional) reasons.push("minimum-notional-unavailable");
  if (boundsInvalid(minPrice, maxPrice) || boundsInvalid(minQuantity, maxQuantity) ||
      boundsInvalid(marketMinQuantity, marketMaxQuantity) || boundsInvalid(minQuantity, marketMaxQuantity) ||
      boundsInvalid(marketMinQuantity, maxQuantity) || boundsInvalid(marketMinNotional, marketMaxNotional)) {
    reasons.push("invalid-rule-bounds");
  }
  return { priceTick, minPrice, maxPrice, quantityStep, minQuantity, maxQuantity,
    marketQuantityStep, marketMinQuantity, marketMaxQuantity, marketMinNotional, marketMaxNotional };
}

function normalizeInstrument(product: TerminalProduct, value: unknown, evidence: RecordValue | undefined): Entry | undefined {
  const row = record(value);
  const symbol = text(row?.symbol);
  const baseAsset = text(row?.baseAsset);
  const quoteAsset = text(row?.quoteAsset);
  if (!row || !symbol || !baseAsset || !quoteAsset) return undefined;
  let id;
  try { id = binanceInstrumentId(product, symbol); } catch { return undefined; }

  const reasons: BinanceCatalogueReason[] = [];
  const tradingStatus = text(row.status);
  const contractType = product === "usdm" ? text(row.contractType) : null;
  const marginAsset = product === "usdm" ? text(row.marginAsset) : null;
  const orderTypes = Array.isArray(row.orderTypes) && row.orderTypes.length <= 32 &&
    row.orderTypes.every((type) => text(type) !== null) ? [...row.orderTypes] as string[] : [];
  if (!tradingStatus) reasons.push("trading-status-unavailable");
  else if (tradingStatus !== "TRADING") reasons.push("not-trading");
  if (product === "spot" && row.isSpotTradingAllowed !== true) {
    reasons.push(row.isSpotTradingAllowed === false ? "spot-disabled" : "spot-permission-unavailable");
  }
  if (product === "usdm" && (!contractType || !marginAsset)) reasons.push("futures-contract-rules-unavailable");
  if (!orderTypes.includes("MARKET")) reasons.push("market-order-unavailable");
  const rules = normalizeRules(product, row.filters, reasons);

  const assessment = evidence && Object.hasOwn(evidence, id) ? record(evidence[id]) : undefined;
  const feeInput = record(assessment?.fee);
  const source = text(feeInput?.source, 120);
  const buy = decimal(feeInput?.buyTaker);
  const sell = decimal(feeInput?.sellTaker);
  const fee = source && buy?.lt(1) && sell?.lt(1) ? { source, buyTaker: buy.toFixed(), sellTaker: sell.toFixed() } : null;
  if (!fee) reasons.push("fee-unavailable");
  const liquidity = record(assessment?.liquidity);
  const depth = decimal(liquidity?.sampledNotional);
  const target = decimal(liquidity?.minimumNotional);
  const liquidityAt = timestamp(liquidity?.observedAt) ? liquidity.observedAt : null;
  if (liquidityAt === null || !depth || !target?.gt(0)) reasons.push("liquidity-unavailable");
  else if (depth.lt(target)) reasons.push("insufficient-liquidity");
  if (assessment?.resourceAllowed !== true) {
    reasons.push(assessment?.resourceAllowed === false ? "resource-budget-denied" : "resource-budget-unavailable");
  }
  return { instrument: { id, product, symbol, baseAsset, quoteAsset, tradingStatus, contractType, marginAsset, orderTypes, rules, fee, reasons },
    search: `${symbol} ${baseAsset}/${quoteAsset}`.toUpperCase(), liquidityAt };
}

function snapshot(value: unknown): Snapshot | undefined {
  const row = record(value);
  const symbols = record(row?.exchangeInfo)?.symbols;
  return timestamp(row?.observedAt) && Array.isArray(symbols) ? { observedAt: row.observedAt, symbols } : undefined;
}

export function readBinanceCatalogueQuery(params: URLSearchParams): BinanceCatalogueQuery | null {
  if (["q", "product", "eligibility", "page"].some((key) => params.getAll(key).length > 1)) return null;
  const search = params.get("q")?.trim() ?? "";
  const product = params.get("product") ?? "all";
  const eligibility = params.get("eligibility") ?? "all";
  const rawPage = params.get("page") ?? "1";
  if (search.length > BINANCE_CATALOGUE_SEARCH_LIMIT ||
      (product !== "all" && product !== "spot" && product !== "usdm") ||
      (eligibility !== "all" && eligibility !== "eligible" && eligibility !== "rejected") ||
      !/^[1-9]\d{0,8}$/.test(rawPage)) return null;
  return { search, product, eligibility, page: Number(rawPage) };
}

export function createBinanceCatalogue(input?: { source: "fixture" | "cached"; snapshot: unknown }, futuresFee?: FuturesFeeResolver) {
  const data = record(input?.snapshot);
  const evidence = record(data?.evidence);
  const capital = record(data?.futuresCapital);
  const observedAt: BinanceCataloguePage["observedAt"] = { spot: null, usdm: null };
  const entries = new Map<string, Entry>();
  let ignoredRows = 0;
  for (const product of products) {
    const market = snapshot(data?.[product]);
    if (!market) continue;
    observedAt[product] = market.observedAt;
    for (const row of market.symbols) {
      const normalized = normalizeInstrument(product, row, evidence);
      if (!normalized) { ignoredRows++; continue; }
      const existing = entries.get(normalized.instrument.id);
      if (existing) {
        const { reasons } = existing.instrument;
        if (!reasons.includes("duplicate-instrument")) {
          existing.instrument = { ...existing.instrument, reasons: [...reasons, "duplicate-instrument"] };
        }
        ignoredRows++;
      } else {
        entries.set(normalized.instrument.id, normalized);
      }
    }
  }
  const ordered = [...entries.values()].sort((a, b) => a.instrument.id.localeCompare(b.instrument.id));
  const source = input && (observedAt.spot !== null || observedAt.usdm !== null) ? input.source : "unavailable";
  const isStale = (at: number, now: number) => at > now || now - at >= MARKET_METADATA_MAX_AGE_MS;
  const withFees = (row: BinanceCatalogueInstrument, now: number): BinanceCatalogueInstrument => {
    if (!futuresFee || source !== "cached" || row.product !== "usdm") return row;
    const selected = row.contractType === "PERPETUAL" && row.marginAsset === "USDT" && row.quoteAsset === "USDT" ?
      futuresFee(row.symbol, now) : null;
    if (usableFuturesFee(selected, row.symbol, now)) {
      return { ...row, fee: { buyTaker: selected.taker, sellTaker: selected.taker, source: futuresFeeLabel(selected) },
        reasons: row.reasons.filter((reason) => reason !== "fee-unavailable") };
    }
    return row.fee === null ? row : { ...row, fee: null, reasons: [...row.reasons, "fee-unavailable"] };
  };
  const screen = (row: BinanceCatalogueInstrument, now: number) => row.product === "usdm" && source === "cached" && capital ?
    { ...row, capital: futuresCapitalScreen(row, Object.hasOwn(capital, row.symbol) ? capital[row.symbol] : undefined, observedAt.usdm!, now) } : row;
  const page = (query: BinanceCatalogueQuery, now = Date.now()): BinanceCataloguePage => {
    const search = query.search.toUpperCase();
    const start = (query.page - 1) * BINANCE_CATALOGUE_PAGE_SIZE;
    const rows: BinanceCatalogueInstrument[] = [];
    let total = 0;
    for (const entry of ordered) {
      if (query.product !== "all" && entry.instrument.product !== query.product || search && !entry.search.includes(search)) continue;
      const row = withFees(entry.instrument, now);
      const staleRules = source === "cached" && isStale(observedAt[row.product]!, now);
      const staleLiquidity = source === "cached" && entry.liquidityAt !== null && isStale(entry.liquidityAt, now);
      const eligible = !row.reasons.length && !staleRules && !staleLiquidity;
      if (query.eligibility !== "all" && (query.eligibility === "eligible") !== eligible) continue;
      if (total++ >= start && rows.length < BINANCE_CATALOGUE_PAGE_SIZE) {
        const projected = screen(row, now);
        rows.push(staleRules || staleLiquidity ? { ...projected, reasons: [...row.reasons, ...(staleRules ? ["stale-rules"] as const : []),
          ...(staleLiquidity ? ["stale-liquidity"] as const : [])] } : projected);
      }
    }
    return { source, observedAt, ignoredRows, page: query.page, total, rows };
  };
  return Object.assign(page, { source, find: (id: string, now = Date.now()) => {
      const entry = entries.get(id);
      return entry && screen(withFees(entry.instrument, now), now);
    },
    isEligible: (id: string, now = Date.now()) => {
      const entry = entries.get(id);
      return !!entry && source === "cached" && withFees(entry.instrument, now).reasons.length === 0 &&
        !isStale(observedAt[entry.instrument.product]!, now) && (entry.liquidityAt === null || !isStale(entry.liquidityAt, now));
    } });
}
