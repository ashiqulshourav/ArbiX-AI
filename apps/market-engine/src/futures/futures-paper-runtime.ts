import { Decimal } from "decimal.js";
import { terminalInstrumentId, type TerminalAccountProjection, type TerminalOpportunity, type TerminalPaperControl,
  type TerminalPosition } from "@arbix/shared-types";
import { FuturesRiskAndLeverageManager, type FuturesRiskPolicy } from "../risk/futures-risk-and-leverage-manager.js";
import { OrderBook } from "../orderbook/order-book.js";
import { researchStrategies, strategyDefinition } from "../research/strategies.js";
import type { ResearchWorkspace } from "../research/research-workspace.js";
import type { FuturesPaperLedger } from "./futures-paper-ledger.js";
import { futuresTakerFee, usableFuturesFee, type FuturesFeeResolver } from "../config/futures-fees.js";
import { closePnl, futuresFill, liquidationPrice, paperAmount, positionCollateral, sideSign,
  type FundingReceipt, type FuturesMarket, type FuturesMarketTerms, type FuturesPlan, type FuturesPosition, type FuturesTerms } from "./futures-paper-model.js";

export const futuresMarketAge = 5_000;
export interface PaperPeerRisk {
  gross: string | null;
  loss: string | null;
  equity: string | null;
  realized: string;
  blocked: boolean;
}

export interface FuturesData {
  market(symbol: string, signal: AbortSignal): Promise<{ market: FuturesMarket; terms: FuturesMarketTerms }>;
  funding(symbol: string, since: number, signal: AbortSignal): Promise<readonly FundingReceipt[]>;
}

interface Options {
  automation: boolean;
  plans: readonly FuturesPlan[];
  fee: FuturesFeeResolver;
  data: FuturesData;
  policy: FuturesRiskPolicy;
  capacity: () => boolean;
  portfolio: () => PaperPeerRisk & { drawdown: string | null };
  now?: () => number;
  intervalMs?: number | null;
  onSample?: (now: number) => void;
  researchDecision?: ResearchWorkspace["paperDecision"];
  operatorGuard?: (input: Parameters<import("../portfolio/paper-operator-settings.js").PaperOperatorSettings["entryGate"]>[0]) => string | null;
  sessionEntry?: (now: number) => string | null;
  sessionFault?: (reason: string) => void;
  onEntry?: () => void;
}

export class FuturesPaperRuntime {
  private readonly manager;
  private readonly now;
  private readonly plans = new Map<string, FuturesPlan>();
  private readonly quotes = new Map<string, { market: FuturesMarket; marks: Decimal[]; book?: OrderBook }>();
  private readonly reasons = new Map<string, string>();
  private mode: TerminalPaperControl["mode"] = "stopped";
  private issue: string | null = null;
  private controller?: AbortController;
  private timer?: ReturnType<typeof setTimeout>;
  private pending?: Promise<void>;
  private ending?: Promise<void>;
  private writeFailed = false;
  private cursor = 0;
  private draining = false;

  constructor(readonly ledger: FuturesPaperLedger, private readonly options: Options) {
    this.manager = new FuturesRiskAndLeverageManager(options.policy);
    this.now = options.now ?? Date.now;
    for (const plan of options.plans) {
      if (this.plans.has(plan.symbol)) throw new Error("Use one Futures plan per contract.");
      this.plans.set(plan.symbol, plan);
    }
    if (ledger.account().control === "armed" || ledger.openCount) this.issue = "Explicit Futures reconciliation is required.";
  }

  get status(): TerminalPaperControl {
    const control = this.ledger.account().control;
    const openPositions = this.ledger.openCount;
    const stopped = this.mode === "stopped" && !this.ending && !this.writeFailed;
    return { mode: this.mode, readOnly: false, automation: this.options.automation, issue: this.issue,
      latched: control === "latched" || this.mode === "stopped" && control === "armed" || this.writeFailed,
      canStart: stopped && control === "stopped" && !openPositions && this.plans.size > 0,
      canRecover: stopped && openPositions > 0, canReset: stopped && control !== "stopped" && !openPositions, openPositions };
  }

  start(recover = false) {
    if (!(recover ? this.status.canRecover : this.status.canStart)) throw new Error("Futures Start is blocked by lifecycle or recovery state.");
    this.ledger.saveControl(recover ? "latched" : "armed");
    this.controller = new AbortController();
    this.quotes.clear();
    this.reasons.clear();
    this.cursor = 0;
    this.draining = false;
    this.issue = null;
    this.mode = recover ? "recovering" : "running";
    this.schedule();
  }

  private schedule() {
    if (this.mode === "stopped" || this.options.intervalMs === null) return;
    this.timer = setTimeout(() => {
      void this.refresh().finally(() => this.schedule());
    }, this.options.intervalMs ?? 2_000);
  }

  refresh(): Promise<void> {
    if (!this.controller || this.controller.signal.aborted || this.mode === "stopped") return Promise.resolve();
    const signal = this.controller.signal;
    return this.pending ??= this.sample(signal).finally(() => { this.pending = undefined; });
  }

  private async sample(signal: AbortSignal): Promise<void> {
    const open = [...this.ledger.openPositions()];
    const watched = new Set(open.map(({ symbol }) => symbol));
    const nowAtSelection = this.now();
    const oldest = open.reduce<FuturesPosition | undefined>((prior, next) => !prior ||
      (this.quotes.get(next.symbol)?.market.observedAt ?? 0) < (this.quotes.get(prior.symbol)?.market.observedAt ?? 0) ? next : prior, undefined);
    const candidates = this.mode === "running" && !this.draining ? [...this.plans.values()].filter((plan) =>
      !watched.has(plan.symbol) && (!this.options.sessionEntry || !this.options.automation || this.reviewed(plan, nowAtSelection)))
      .map((plan) => plan.symbol) : [];
    const symbols = candidates.length ? candidates : [...watched];
    if (!symbols.length) return;
    const symbol = oldest && nowAtSelection - (this.quotes.get(oldest.symbol)?.market.observedAt ?? 0) >= 3_000
      ? oldest.symbol : symbols[this.cursor++ % symbols.length]!;
    let position = open.find((item) => item.symbol === symbol);
    let input: Awaited<ReturnType<FuturesData["market"]>>;
    try {
      input = await this.options.data.market(symbol, signal);
      signal.throwIfAborted();
    } catch {
      if (!signal.aborted) {
        this.quotes.delete(symbol);
        this.issue = "Public Futures mark, depth or rules are unavailable.";
        this.reasons.set(symbol, this.issue);
        this.options.sessionFault?.(this.issue);
      }
      return;
    }
    try {
      const { market, terms } = input;
      let now = this.now();
      const before = this.quotes.get(symbol);
      const bid = paperAmount(market.bids[0]?.price);
      const ask = paperAmount(market.asks[0]?.price);
      if (market.symbol !== symbol || !market.revision || !this.fresh(market, now) || bid.lte(0) || ask.lte(bid) ||
          paperAmount(market.mark).lte(0) || terms.observedAt > now || now - terms.observedAt > this.options.policy.maxRulesAgeMs) {
        this.quotes.delete(symbol);
        this.reasons.set(symbol, "Fresh, synchronized mark, depth and rules are required.");
        this.options.sessionFault?.("Futures mark, depth or trading rules failed synchronization.");
        return;
      }
      const marks = before && market.observedAt - before.market.observedAt <= 20_000 && before.market.markAt < market.markAt
        ? [...before.marks.slice(-7), paperAmount(market.mark)] : [paperAmount(market.mark)];
      this.quotes.set(symbol, { market, marks });
      this.issue = null;

      if (position && now >= position.nextFundingAt) {
        let receipts: readonly FundingReceipt[];
        try {
          receipts = await this.options.data.funding(symbol, position.nextFundingAt, signal);
          signal.throwIfAborted();
        } catch {
          if (!signal.aborted) {
            this.issue = "Unresolved Futures funding. Position and margin are retained.";
            this.options.sessionFault?.(this.issue);
          }
          return;
        }
        now = this.now();
        for (const receipt of receipts) {
          if (receipt.time > now) break;
          if (receipt.time !== position.nextFundingAt || paperAmount(receipt.mark).lte(0) || paperAmount(receipt.rate).abs().gte(1)) break;
          position = this.ledger.fund(position.id, receipt);
        }
      }
      if (position) this.manage(position, market, terms, now);
      else this.enter(this.plans.get(symbol)!, market, terms, marks, now);
      this.options.onSample?.(now);
    } catch (error) {
      this.issue = error instanceof Error ? error.message : "Futures paper processing failed.";
      this.writeFailed = true;
      // Stop synchronously, then drain the current sample from outside its own call stack.
      this.mode = "stopped";
      this.controller?.abort();
      try { this.ledger.saveControl("latched"); } catch { /* The armed marker still blocks restart. */ }
      this.options.sessionFault?.(this.issue);
    }
  }

  private fresh(market: FuturesMarket, now: number) {
    return [market.observedAt, market.markAt].every((at) => Number.isSafeInteger(at) && at > 0 && at <= now && now - at <= futuresMarketAge);
  }

  private enter(plan: FuturesPlan, market: FuturesMarket, marketTerms: FuturesMarketTerms, marks: readonly Decimal[], now: number) {
    const deny = (reason: string) => { this.reasons.set(plan.symbol, reason); };
    if (!this.options.automation) return deny("Futures paper automation is off.");
    if (this.mode !== "running" || this.draining) return deny("Futures paper entries are closed.");
    if (this.ledger.consumed(plan.id)) return deny("This configured paper intent has already filled.");
    const feeEvidence = this.options.fee(plan.symbol, now);
    if (!usableFuturesFee(feeEvidence, plan.symbol, now)) return deny("Verified account rates or an explicit Futures fee estimate are required.");
    if (plan.evidence?.takerFee !== feeEvidence.taker) return deny("Reviewed Futures strategy evidence must use the selected taker fee.");
    if (this.options.sessionEntry && !this.reviewed(plan, now)) return deny("Session requires an eligible reviewed Futures strategy.");
    const terms: FuturesTerms = { ...marketTerms, fee: feeEvidence.taker, feeEvidence };
    if (!plan.evidence || marks.length < 3) return deny("Strategy evidence or fresh mark samples are unavailable.");
    if (!Number.isSafeInteger(market.nextFundingAt) || market.nextFundingAt <= now || !this.options.capacity()) {
      return deny("Funding schedule or processing capacity is unavailable.");
    }
    const peer = this.options.portfolio();
    const own = this.risk(now);
    if (peer.blocked || peer.gross === null || peer.loss === null || own.gross === null || own.loss === null || peer.drawdown === null) {
      return deny("Combined portfolio risk evidence or recovery clearance is unavailable.");
    }
    const gross = new Decimal(own.gross).plus(peer.gross);
    const loss = new Decimal(own.loss).plus(peer.loss);
    const sign = sideSign(plan.side);
    const limit = paperAmount(plan.entry);
    const stop = paperAmount(plan.stop);
    const target = paperAmount(plan.takeProfit);
    const mark = paperAmount(market.mark);
    if (mark.minus(stop).mul(sign).lte(0) || target.minus(mark).mul(sign).lte(0)) return deny("Mark is outside the configured protected range.");
    if (![limit, stop, target].every((price) => price.mod(terms.tick).isZero())) return deny("Entry or protection price is off the exchange tick.");
    const side = sign === 1 ? "buy" : "sell";
    const levels = sign === 1 ? market.asks : market.bids;
    const price = Decimal.max(limit, levels[0]!.price);
    const available = paperAmount(own.available);
    const maximumLeverage = Math.min(terms.maxLeverage, this.options.policy.tiers[plan.requestedTier ?? "NORMAL"].maxLeverage);
    const feeRate = paperAmount(terms.fee);
    const maxBudget = available.div(new Decimal(1).div(maximumLeverage).plus(feeRate.mul(2)));
    const maxNotional = Decimal.min(plan.notional, terms.maxNotional, maxBudget,
      new Decimal(this.options.policy.correlatedExposureLimit).minus(gross));
    if (maxNotional.lte(0)) return deny("No remaining Futures notional or collateral budget.");
    const requested = Decimal.min(maxNotional.div(price), terms.maxQuantity).div(terms.step).floor().mul(terms.step);
    const fill = futuresFill(levels, side, requested, terms.step, limit);
    if (!fill || fill.quantity.lt(terms.minQuantity) || Decimal.min(mark.mul(fill.quantity), fill.notional).lt(terms.minNotional)) {
      return deny("Conditional entry or executable minimum quantity/notional was not met.");
    }
    if (target.minus(fill.price).mul(sign).lte(0)) return deny("The executable entry does not leave a valid take-profit.");
    const instrumentId = terminalInstrumentId("usdm", plan.symbol);
    if (plan.strategy.startsWith("research:")) {
      const decision = this.options.researchDecision?.(plan.strategy.slice(9), instrumentId, plan.side, now);
      if (!decision || typeof decision === "string" || decision.side !== plan.side || !decision.entry ||
          fill.price.minus(decision.entry).mul(sign).gt(0)) return deny("Fresh reviewed research entry conditions are unavailable or invalidated.");
      const rule = strategyDefinition(decision.strategyId);
      if (fill.price.minus(stop).mul(sign).div(fill.price).mul(10_000).gt(rule.stopBps) ||
          target.minus(fill.price).mul(sign).div(fill.price).mul(10_000).lt(rule.targetBps) ||
          decision.interval !== "1m" || plan.maxHoldingMs > rule.maxBars * 60_000) {
        return deny("Configured protection or holding time exceeds the research rule envelope.");
      }
    }
    const stressed = stop.mul(new Decimal(1).minus(paperAmount(plan.stressBps).mul(sign).div(10_000)));
    const fee = futuresTakerFee(fill.notional, feeRate);
    const reserve = futuresTakerFee(Decimal.max(stressed, target, fill.price).mul(fill.quantity), feeRate);
    const quotedFunding = paperAmount(market.indicativeFundingRate).mul(sign);
    const fundingLimit = paperAmount(plan.maxFundingRate);
    if (quotedFunding.gt(fundingLimit)) return deny("Indicative funding exceeds the reviewed loss allowance.");
    const funding = fill.notional.mul(fundingLimit).mul(Math.ceil(plan.maxHoldingMs / terms.fundingIntervalMs) + 1);
    const maximumLoss = new Decimal(this.options.policy.drawdownLimit).minus(peer.drawdown).minus(loss);
    if (maximumLoss.lte(0)) return deny("Combined maximum-loss allowance is exhausted.");
    const volatility = Decimal.max(...marks).minus(Decimal.min(...marks)).div(mark).mul(10_000);
    const scenarios = Array.from({ length: maximumLeverage }, (_, i) => {
      const leverage = i + 1;
      const initial = fill.notional.div(leverage).toDecimalPlaces(12, Decimal.ROUND_UP);
      return { leverage, initialMargin: initial.toFixed(), maintenanceMargin: fill.notional.mul(terms.maintenance).toFixed(),
        liquidationPrice: liquidationPrice(plan.side, fill.price, fill.quantity, initial, terms.maintenance, terms.fee)?.toFixed() ?? null };
    });
    const decision = this.manager.evaluate({ requestedTier: plan.requestedTier, instrumentId, strategyId: plan.strategy, side: plan.side,
      quantity: fill.quantity.toFixed(), entryPrice: fill.price.toFixed(), stopPrice: plan.stop, stressedExitPrice: stressed.toFixed(),
      stopProtectionId: plan.id, roundTripFees: fee.plus(reserve).toFixed(), adverseFundingCost: funding.toFixed(), now,
      evidence: plan.evidence, highApproval: plan.highApproval,
      market: { revision: market.revision, observedAt: market.observedAt, synchronized: true,
        regime: volatility.gt(this.options.policy.tiers.MEDIUM.maxVolatilityBps) ? "elevated" : "normal", volatilityBps: volatility.toFixed(),
        spreadBps: new Decimal(market.asks[0]!.price).minus(market.bids[0]!.price).div(mark).mul(10_000).toFixed(),
        signalScore: "1", executableDepth: fill.notional.toFixed() },
      instrument: { rulesVersion: terms.revision, observedAt: terms.observedAt, maxLeverage: maximumLeverage,
        minNotional: terms.minNotional, maxNotional: terms.maxNotional, quantityStep: terms.step,
        minQuantity: terms.minQuantity, maxQuantity: terms.maxQuantity, scenarios },
      portfolio: { revision: `paper:${now}`, observedAt: now, availableMargin: available.toFixed(), correlatedExposure: gross.toFixed(),
        grossExposure: gross.toFixed(), remainingLossBudget: maximumLoss.toFixed(), drawdown: peer.drawdown, hasProcessingCapacity: true } });
    if (!decision.allowed) return deny(decision.reason);
    const gate = this.options.sessionEntry?.(now) ?? this.options.operatorGuard?.({ product: "usdm", id: instrumentId,
      strategy: plan.strategy, now, observedAt: market.observedAt, leverage: decision.leverage, tier: decision.tier,
      committed: new Decimal(own.reserved).plus(decision.audit.initialMargin).plus(reserve).plus(fee).toFixed(),
      exposure: Decimal.max(fill.notional, mark.mul(fill.quantity)).toFixed(), loss: decision.audit.stressedLoss });
    if (gate) return deny(gate);
    this.ledger.enter({ planId: plan.id, instrumentId, symbol: plan.symbol, side: plan.side, strategy: plan.strategy,
      quantity: fill.quantity.toFixed(), entry: fill.price.toFixed(), stop: plan.stop, takeProfit: plan.takeProfit,
      initialMargin: decision.audit.initialMargin, exitReserve: reserve.toFixed(), terms, decision, fees: fee.toFixed(),
      funding: "0", realized: fee.neg().toFixed(), enteredAt: now, expiresAt: now + plan.maxHoldingMs,
      closedAt: null, nextFundingAt: market.nextFundingAt, exitReason: null }, fill, fee);
    this.options.onEntry?.();
    deny(fill.quantity.lt(requested) ? "Partial IOC filled. The remainder was canceled." : "Paper entry settled.");
  }

  private manage(position: FuturesPosition, market: FuturesMarket, terms: FuturesMarketTerms, now: number) {
    const mark = paperAmount(market.mark);
    const quantity = paperAmount(position.quantity);
    const sign = sideSign(position.side);
    const collateral = positionCollateral(position);
    const liquidation = collateral.plus(closePnl(position.side, position.entry, mark, quantity))
      .lte(mark.mul(quantity).mul(paperAmount(position.terms.maintenance).plus(position.terms.fee)));
    const drawdown = this.options.portfolio().drawdown;
    const reason = liquidation ? "isolated liquidation" : position.exitReason ??
      (this.mode === "recovering" ? "operator recovery" : this.draining ? "session drain" : drawdown !== null && paperAmount(drawdown).gte(this.options.policy.drawdownLimit)
        ? "portfolio maximum loss" : mark.minus(position.stop).mul(sign).lte(0) ? "hard stop-loss"
        : mark.minus(position.takeProfit).mul(sign).gte(0) ? "take-profit" : now >= position.expiresAt ? "maximum holding time" :
          position.strategy.startsWith("research:") && this.options.researchDecision?.(position.strategy.slice(9),
            position.instrumentId, position.side, now, true) === "exit" ? "research strategy invalidated" : null);
    if (!reason) {
      if (position.nextFundingAt !== market.nextFundingAt) this.issue = "Futures funding schedule differs from the durable position.";
      return;
    }
    position = this.ledger.requestExit(position, reason);
    this.reasons.set(position.symbol, reason);
    if (now >= position.nextFundingAt || position.nextFundingAt !== market.nextFundingAt || !this.fresh(market, now)) {
      this.issue = "Exit pending verified funding and a fresh executable book.";
      return;
    }
    if (terms.step !== position.terms.step || !quantity.mod(terms.step).isZero()) {
      this.issue = "Exit pending compatible contract quantity rules.";
      return;
    }
    if (this.ledger.reduced(position.id, market.revision)) return;
    const fill = futuresFill(sign === 1 ? market.bids : market.asks, sign === 1 ? "sell" : "buy",
      Decimal.min(quantity, terms.maxQuantity).div(terms.step).floor().mul(terms.step), terms.step);
    if (!fill || fill.quantity.lt(terms.minQuantity)) {
      this.issue = "Reduce-only exit has insufficient executable depth.";
      return;
    }
    this.ledger.reduce(position.id, fill, now, market.revision, liquidation || reason === "isolated liquidation");
  }

  get chartSignal() { return this.mode !== "stopped" ? this.controller?.signal : undefined; }

  private reviewed(plan: FuturesPlan, now: number): boolean {
    const { evidence } = plan;
    const fee = this.options.fee(plan.symbol, now);
    if (!evidence || !usableFuturesFee(fee, plan.symbol, now) || evidence.takerFee !== fee.taker ||
        evidence.observedAt > now || now - evidence.observedAt > this.options.policy.maxEvidenceAgeMs ||
        !researchStrategies.some((rule) => plan.strategy === `research:${rule.id}@${rule.version}`)) return false;
    const minimum = this.options.policy.tiers.NORMAL;
    const samples = [[evidence.backtest, minimum.minBacktestSamples], [evidence.outOfSample, minimum.minOutOfSampleSamples],
      [evidence.paper, minimum.minPaperSamples]] as const;
    return samples.every(([sample, count]) => sample.samples >= count && paperAmount(sample.netAfterCosts).gt(0));
  }

  sessionInstruments(now: number) {
    return [...this.plans.values()].filter((plan) => !this.options.automation || this.reviewed(plan, now) && !this.ledger.consumed(plan.id))
      .map((plan) => terminalInstrumentId("usdm", plan.symbol));
  }

  sessionReady(now: number): boolean {
    return this.mode === "running" && !this.writeFailed && [...this.quotes.values()].some(({ market }) => this.fresh(market, now));
  }

  sessionDrain(): void { this.draining = true; }

  acceptsContract(symbol: string): boolean {
    return this.plans.has(symbol) || [...this.ledger.openPositions()].some((row) => row.symbol === symbol);
  }

  chartMark(symbol: string) {
    const market = this.quotes.get(symbol)?.market;
    return market ? { price: market.mark, time: market.markAt } : null;
  }

  marketBook(symbol: string): OrderBook | undefined {
    const quote = this.quotes.get(symbol);
    if (!quote || this.mode === "stopped") return undefined;
    if (!quote.book) {
      const book = new OrderBook();
      const { market } = quote;
      book.loadSnapshot({ bids: [...market.bids], asks: [...market.asks], updateId: Number(market.revision) }, market.observedAt);
      quote.book = book;
    }
    return quote.book;
  }

  async stop(emergency = false): Promise<void> {
    if (this.ending) {
      if (emergency) this.ledger.saveControl("latched");
      return this.ending;
    }
    this.mode = "stopped";
    this.controller?.abort();
    clearTimeout(this.timer);
    this.ending = Promise.resolve().then(async () => {
      await this.pending;
      if (emergency || this.ledger.openCount > 0 || this.writeFailed) {
        this.ledger.saveControl("latched");
        this.issue = "Futures stopped with a durable recovery latch.";
      } else if (this.ledger.account().control === "armed") this.ledger.saveControl("stopped");
      if (this.writeFailed) throw new Error("Futures ledger requires reconciliation.");
    }).finally(() => { this.ending = undefined; });
    return this.ending;
  }

  reset(): void {
    if (!this.status.canReset) throw new Error("Futures reset requires a healthy, stopped and flat ledger.");
    this.ledger.saveControl("stopped");
    this.issue = null;
  }

  value(position: FuturesPosition, now: number): TerminalPosition {
    const market = this.quotes.get(position.symbol)?.market;
    const open = position.closedAt === null;
    const quantity = paperAmount(position.quantity);
    const mark = open && market ? paperAmount(market.mark) : null;
    const collateral = positionCollateral(position);
    return { id: `future-${position.id}`, instrumentId: position.instrumentId, product: "usdm", symbol: position.symbol, side: position.side,
      entry: position.entry, mark: mark?.toFixed() ?? null, quantity: position.quantity,
      exposure: open ? mark?.mul(quantity).toFixed() ?? null : "0",
      unrealizedPnl: mark ? closePnl(position.side, position.entry, mark, quantity)
        .minus(futuresTakerFee(mark.mul(quantity), position.terms.fee)).toFixed() : null,
      stopLoss: position.stop, takeProfit: position.takeProfit, liquidationPrice: open && now < position.nextFundingAt &&
        market?.nextFundingAt === position.nextFundingAt
        ? liquidationPrice(position.side, paperAmount(position.entry), quantity, collateral, position.terms.maintenance, position.terms.fee)?.toFixed() ?? null : null,
      freshness: mark && market ? this.fresh(market, now) && this.mode !== "stopped" ? "fresh" : "stale" : "unavailable",
      details: { strategy: position.strategy, enteredAt: position.enteredAt, leverage: String(position.decision.leverage),
        leverageTier: position.decision.tier, margin: collateral.toFixed(),
        executablePrice: open && market ? (position.side === "LONG" ? market.bids[0]?.price : market.asks[0]?.price) ?? null : null },
      paper: { costBasis: position.initialMargin, realizedPnl: position.realized, fees: position.fees, strategy: position.strategy,
        state: !open ? "closed" : position.exitReason ? "exit pending" : "open", enteredAt: position.enteredAt,
        exitedAt: position.closedAt, detail: position.exitReason } };
  }

  risk(now: number): PaperPeerRisk & { reserved: string; available: string } {
    let gross = new Decimal(0), loss = new Decimal(0), unrealized = new Decimal(0), reserved = new Decimal(0);
    let fresh = true;
    for (const position of this.ledger.openPositions()) {
      const row = this.value(position, now);
      reserved = reserved.plus(positionCollateral(position)).plus(position.exitReserve);
      fresh &&= row.freshness === "fresh" && now < position.nextFundingAt &&
        this.quotes.get(position.symbol)?.market.nextFundingAt === position.nextFundingAt;
      gross = gross.plus(Decimal.max(row.exposure ?? 0, new Decimal(position.quantity).mul(position.entry)));
      loss = loss.plus(new Decimal(position.decision.audit.stressedLoss).mul(position.quantity)
        .mul(position.entry).div(position.decision.audit.notional));
      unrealized = unrealized.plus(row.unrealizedPnl ?? 0);
    }
    const account = this.ledger.account();
    return { gross: fresh ? gross.toFixed() : null, loss: fresh ? loss.toFixed() : null,
      equity: fresh ? new Decimal(account.wallet).plus(unrealized).toFixed() : null, realized: account.realized,
      available: Decimal.max(0, Decimal.min(account.budget, account.wallet).minus(reserved)).toFixed(), reserved: reserved.toFixed(),
      blocked: !fresh || this.status.latched || this.mode === "recovering" };
  }

  account(now: number): TerminalAccountProjection {
    const ledger = this.ledger.account();
    const risk = this.risk(now);
    return { balance: ledger.wallet, equity: risk.equity, realizedPnl: ledger.realized,
      unrealizedPnl: risk.equity === null ? null : new Decimal(risk.equity).minus(ledger.wallet).toFixed(),
      tradingFees: ledger.fees, fundingPnl: ledger.funding, reservedCapital: risk.reserved, availableMargin: risk.available,
      freshness: risk.equity === null ? "unavailable" : "fresh" };
  }

  watchlist(): TerminalOpportunity[] {
    return [...this.plans.values()].slice(0, 24).map((plan) => ({ instrumentId: terminalInstrumentId("usdm", plan.symbol),
      side: plan.side, entryLevel: plan.entry, stopLoss: plan.stop, takeProfit: plan.takeProfit, strategy: plan.strategy, evidence: plan.evidence?.version ?? null,
      observedAt: this.quotes.get(plan.symbol)?.market.observedAt ?? null,
      reason: this.reasons.get(plan.symbol) ?? (this.mode === "stopped" ? "Futures engine stopped." : "Waiting for fresh market evidence.") }));
  }
}
