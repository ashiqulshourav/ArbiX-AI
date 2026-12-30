import { Decimal } from "decimal.js";
import { quantity, readBoundedJson, record, rows, spotTestnetOrigin, spotTestnetProtectionSymbol as symbol } from "./binance-private-rest.js";
import type { BinanceExecutionIntent, ExecutionRules } from "./binance-execution.js";

export const testnetAllocation = "20";
export const testnetLossLimit = "0.30";
export const testnetExposure = "50";
const D = Decimal.clone({ precision: 50 });
export const decimal = (value: unknown) => new D(quantity(value).toFixed());
const max = (a: Decimal, b: Decimal) => D.max(a, b);
const min = (a: Decimal, b: Decimal) => D.min(a, b);
export const floorGrid = (value: Decimal, step: Decimal) => value.div(step).floor().mul(step);
const ceilGrid = (value: Decimal, step: Decimal) => value.div(step).ceil().mul(step);
export type TestnetRates = { takerBuy: string; takerSell: string; makerSell: string };

export function spotTestnetMarket(dispatch: typeof fetch, now = Date.now) {
  return spotOrderMarket(dispatch, "testnet", symbol, now);
}

export function spotOrderMarket(dispatch: typeof fetch, environment: "testnet" | "production", symbol: string, now = Date.now) {
  if (!/^[A-Z0-9]{1,16}USDT$/.test(symbol)) throw new Error("Invalid native Spot market symbol.");
  const origin = environment === "testnet" ? spotTestnetOrigin : "https://api.binance.com";
  const scope = environment === "testnet" ? "Spot Testnet" : "Spot Production";
  async function get(path: "exchangeInfo" | "ticker/price" | "referencePrice" | "avgPrice" | "depth", signal: AbortSignal) {
    const url = new URL(`/api/v3/${path}`, origin);
    url.searchParams.set("symbol", symbol);
    if (path === "depth") url.searchParams.set("limit", "5");
    let response: Response;
    try { response = await dispatch(url, { method: "GET", redirect: "error", signal }); }
    catch { throw new Error(`${scope} ${path} request unavailable.`); }
    if (!response.ok || !response.body) {
      await response.body?.cancel();
      throw new Error(`${scope} ${path} HTTP ${response.status}.`);
    }
    try { return record(await readBoundedJson(response.body, signal, 64 * 1024)); }
    catch { throw new Error(`${scope} ${path} response invalid.`); }
  }
  async function limits(signal: AbortSignal) {
    const observedAt = now();
    const symbols = rows((await get("exchangeInfo", signal)).symbols);
    const row = symbols[0];
    if (symbols.length !== 1 || !row || row.symbol !== symbol || row.baseAsset !== symbol.slice(0, -4) || row.quoteAsset !== "USDT") {
      throw new Error("Spot symbol rules do not match the requested instrument.");
    }
    const filters = rows(row.filters);
    const byType = new Map(filters.map((filter) => [filter.filterType, filter]));
    if (byType.size !== filters.length) throw new Error("Duplicate Spot symbol filters.");
    const need = (name: string) => record(byType.get(name));
    const { minPrice, maxPrice, tickSize } = need("PRICE_FILTER");
    const { stepSize, minQty, maxQty } = need("LOT_SIZE");
    const marketLot = need("MARKET_LOT_SIZE");
    const step = decimal(stepSize);
    const tick = decimal(tickSize);
    const marketStep = decimal(marketLot.stepSize);
    const marketMaximum = decimal(marketLot.maxQty);
    if (step.isZero() || tick.isZero() || marketStep.gt(0) && !step.mod(marketStep).isZero()) {
      throw new Error("Spot lot grids cannot be safely combined.");
    }
    const minimum = max(decimal(minQty), decimal(marketLot.minQty));
    const maximum = marketMaximum.gt(0) ? min(decimal(maxQty), marketMaximum) : decimal(maxQty);
    const range = byType.get("NOTIONAL");
    const single = byType.get("MIN_NOTIONAL");
    if (!range && !single || range && (typeof range.applyMinToMarket !== "boolean" || typeof range.applyMaxToMarket !== "boolean") ||
        single && typeof single.applyToMarket !== "boolean") throw new Error("Unknown Spot notional scope.");
    const notional = max(range ? decimal(range.minNotional) : new D(0), single ? decimal(single.minNotional) : new D(0));
    const maxNotional = range ? decimal(range.maxNotional) : new D(testnetExposure);
    const marketMin = max(range?.applyMinToMarket ? decimal(range.minNotional) : new D(0),
      single?.applyToMarket ? decimal(single.minNotional) : new D(0));
    const maxMarket = range?.applyMaxToMarket ? maxNotional : undefined;
    if (minimum.lte(0) || minimum.gt(maximum) || notional.lte(0) || notional.gt(maxNotional)) throw new Error("Invalid Spot rule bounds.");
    const percent = ["PERCENT_PRICE", "PERCENT_PRICE_BY_SIDE"].flatMap((type) => {
      const filter = byType.get(type);
      return filter ? [{ type, filter }] : [];
    });
    const supported = row.status === "TRADING" && row.isSpotTradingAllowed === true && row.ocoAllowed === true &&
      Array.isArray(row.orderTypes) && ["LIMIT", "LIMIT_MAKER", "STOP_LOSS"].every((type) => (row.orderTypes as unknown[]).includes(type));
    const rule = { observedAt, step: step.toFixed(), tick: tick.toFixed(), minimum: minimum.toFixed(),
      maxQuantity: maximum.toFixed(), minNotional: notional.toFixed(), maxNotional: maxNotional.toFixed(), ocoAllowed: supported };
    return { rule, step, tick, minimum, maximum, notional, maxNotional, marketMin, maxMarket,
      minPrice: decimal(minPrice), maxPrice: decimal(maxPrice), percent,
      averagePeriods: [range?.applyMinToMarket || range?.applyMaxToMarket ? range.avgPriceMins : undefined,
        single?.applyToMarket ? single.avgPriceMins : undefined].filter((value) => value !== undefined) };
  }
  async function snapshot(signal: AbortSignal) {
    const [rules, last, reference, average, book] = await Promise.all([
      limits(signal), get("ticker/price", signal), get("referencePrice", signal), get("avgPrice", signal), get("depth", signal),
    ]);
    if (last.symbol !== symbol || reference.symbol !== symbol || !Array.isArray(book.asks) || !Array.isArray(book.bids) ||
        book.asks.length > 5 || book.bids.length > 5) throw new Error("Incomplete Spot market evidence.");
    const levels = (list: unknown[]) => list.map((value) => {
      if (!Array.isArray(value) || value.length !== 2) throw new Error("Invalid Spot depth level.");
      const price = decimal(value[0]), size = decimal(value[1]);
      if (price.lte(0) || size.lte(0)) throw new Error("Invalid Spot depth level.");
      return { price, size };
    });
    const asks = levels(book.asks), bids = levels(book.bids);
    const ask = asks[0], bid = bids[0], trade = decimal(last.price);
    const fresh = (at: unknown) => typeof at === "number" && Number.isSafeInteger(at) && at <= now() + 1_000 && now() - at <= 15_000;
    if (!ask || !bid || bid.price.gte(ask.price) || trade.lte(0) ||
        asks.some((level, i) => i > 0 && level.price.lte(asks[i - 1]!.price)) ||
        bids.some((level, i) => i > 0 && level.price.gte(bids[i - 1]!.price))) throw new Error("Invalid Spot book.");
    const ref = reference.referencePrice === null ? null : decimal(reference.referencePrice);
    if (ref && (ref.lte(0) || !fresh(reference.timestamp))) throw new Error("Stale Spot reference price.");
    const filterPrice = (minutes: unknown) => {
      if (ref) return ref;
      if (minutes === 0) return trade;
      if (typeof minutes !== "number" || minutes !== average.mins || !fresh(average.closeTime)) throw new Error("Unknown Spot filter average.");
      const price = decimal(average.price);
      if (price.lte(0)) throw new Error("Invalid Spot filter average.");
      return price;
    };
    const rule: ExecutionRules = { ...rules.rule, reference: trade.toFixed() };
    return { ...rules, rule, trade, ask: ask.price, bid: bid.price, asks, filterPrice,
      marketReferences: rules.averagePeriods.map(filterPrice) };
  }
  return { limits, snapshot };
}

export type SpotTestnetMarket = Awaited<ReturnType<ReturnType<typeof spotTestnetMarket>["snapshot"]>>;

export function validateSpotTestnetOrder(view: SpotTestnetMarket, intent: BinanceExecutionIntent, size: Decimal, entry: boolean) {
  const limit = decimal(intent.limit), stop = decimal(intent.stop), target = decimal(intent.target);
  const validLevel = (level: Decimal) => level.gt(0) && level.gte(view.minPrice) &&
    (view.maxPrice.isZero() || level.lte(view.maxPrice)) && level.mod(view.tick).isZero();
  if (!view.rule.ocoAllowed || !size.mod(view.step).isZero() || size.lt(view.minimum) || size.gt(view.maximum) ||
      ![limit, stop, target].every(validLevel) || stop.gte(view.trade) || target.lte(view.trade) || target.lte(view.bid)) {
    throw new Error("Spot prices, quantity or native protection fail current filters.");
  }
  for (const { type, filter } of view.percent) {
    const reference = view.filterPrice(filter.avgPriceMins);
    const band = (price: Decimal, low: unknown, high: unknown) => {
      if (price.lt(reference.mul(decimal(low))) || price.gt(reference.mul(decimal(high)))) throw new Error("Spot percent-price filter failed.");
    };
    if (type === "PERCENT_PRICE") {
      if (entry) band(limit, filter.multiplierDown, filter.multiplierUp);
      for (const price of [stop, target]) band(price, filter.multiplierDown, filter.multiplierUp);
    } else {
      if (entry) band(limit, filter.bidMultiplierDown, filter.bidMultiplierUp);
      for (const price of [stop, target]) band(price, filter.askMultiplierDown, filter.askMultiplierUp);
    }
  }
  const markets = view.marketReferences.map((price) => price.mul(size));
  const quote = (price: Decimal) => price.mul(size);
  const prices = entry ? [limit] : [limit, target, stop];
  if (prices.some((price) => quote(price).lt(view.notional) || quote(price).gt(view.maxNotional)) ||
      !entry && markets.some((value) => value.lt(view.marketMin) || view.maxMarket && value.gt(view.maxMarket)) ||
      entry && view.asks.filter(({ price }) => price.lte(limit)).reduce((sum, { size }) => sum.plus(size), new D(0)).lt(size)) {
    throw new Error("Spot notional or executable entry liquidity is insufficient.");
  }
}

export function testnetScenarioRisk(view: SpotTestnetMarket, intent: BinanceExecutionIntent, fees: TestnetRates) {
  const size = decimal(intent.quantity), entry = decimal(intent.limit), stop = decimal(intent.stop);
  const stressedPrice = floorGrid(stop.mul("0.9975"), view.tick);
  if (stressedPrice.lte(0)) throw new Error("Spot stressed execution price is unavailable.");
  const entryFee = entry.mul(size).mul(decimal(fees.takerBuy));
  const exitRate = max(decimal(fees.makerSell), decimal(fees.takerSell));
  const exitFee = decimal(intent.target).mul(size).mul(exitRate);
  const slip = stop.minus(stressedPrice).mul(size);
  const sellable = floorGrid(size.mul(new D(1).minus(decimal(fees.takerBuy))), view.step);
  // Allow one extra lot of precision loss in the stress scenario even at a zero fee rate.
  const conservative = min(sellable, size.minus(view.step));
  validateSpotTestnetOrder(view, intent, size, true);
  validateSpotTestnetOrder(view, intent, conservative, false);
  if (conservative.mul(stressedPrice).lt(view.notional)) throw new Error("The stressed execution fails the minimum notional.");
  const principal = entry.mul(size);
  const stressedLoss = max(principal.minus(conservative.mul(stressedPrice)).plus(exitFee), entry.minus(stop).mul(size).plus(entryFee).plus(exitFee).plus(slip));
  const reserve = principal.plus(entryFee).plus(exitFee).plus(slip);
  if (reserve.gt(testnetAllocation) || principal.gt(testnetExposure) || stressedLoss.gt(testnetLossLimit)) throw new Error("Spot order exceeds the conservative capital or loss policy.");
  return { principal: principal.toFixed(), reserve: reserve.toFixed(), entryFee: entryFee.toFixed(), exitFee: exitFee.toFixed(),
    slippage: slip.toFixed(), stressedPrice: stressedPrice.toFixed(), stressedLoss: stressedLoss.toFixed(),
    conservativeSellable: conservative.toFixed() };
}

export function proposeSpotTestnet(view: SpotTestnetMarket, id: string, fees: TestnetRates): BinanceExecutionIntent {
  const stop = floorGrid(view.ask.mul("0.995"), view.tick);
  const stress = floorGrid(stop.mul("0.9975"), view.tick);
  if (stress.lte(0)) throw new Error("No valid stress price.");
  const protect = ceilGrid(max(view.notional.mul("1.02").div(stress), view.minimum), view.step);
  const netFactor = new D(1).minus(decimal(fees.takerBuy));
  if (netFactor.lte(0)) throw new Error("No legal net base quantity after fees.");
  const size = max(ceilGrid(protect.div(netFactor), view.step), protect.plus(view.step));
  return { id, symbol, product: "spot", side: "BUY", quantity: size.toFixed(), limit: view.ask.toFixed(), stop: stop.toFixed(),
    target: ceilGrid(view.ask.mul("1.05"), view.tick).toFixed() };
}
