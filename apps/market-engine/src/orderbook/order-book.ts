import { Decimal } from "decimal.js";

export interface PriceLevel {
  price: string;
  quantity: string;
}

export interface OrderBookSnapshot {
  bids: PriceLevel[];
  asks: PriceLevel[];
  updateId: number;
}

export class OrderBook {
  private bids = new Map<string, string>();
  private asks = new Map<string, string>();

  private lastUpdateId = 0;
  private lastUpdatedAt = 0;
  private valid = false;

  constructor(private readonly depthLimit?: number) {}

  loadSnapshot(snapshot: OrderBookSnapshot, observedAt = Date.now()): void {
    this.validateUpdateId(snapshot.updateId);

    const nextBids = new Map<string, string>();
    const nextAsks = new Map<string, string>();

    this.applyLevels(nextBids, snapshot.bids);
    this.applyLevels(nextAsks, snapshot.asks);
    this.trimDepth(nextBids, nextAsks);

    this.bids = nextBids;
    this.asks = nextAsks;

    this.lastUpdateId = snapshot.updateId;
    this.lastUpdatedAt = observedAt;
    this.valid = true;
  }

  applyUpdate(bids: PriceLevel[], asks: PriceLevel[], updateId: number, observedAt = Date.now()): void {
    if (!this.valid) {
      throw new Error("Cannot update an invalid order book");
    }

    this.validateUpdateId(updateId);

    const nextBids = new Map(this.bids);
    const nextAsks = new Map(this.asks);

    this.applyLevels(nextBids, bids);
    this.applyLevels(nextAsks, asks);
    this.trimDepth(nextBids, nextAsks);

    this.bids = nextBids;
    this.asks = nextAsks;

    this.lastUpdateId = updateId;
    this.lastUpdatedAt = observedAt;
  }

  private trimDepth(bids: Map<string, string>, asks: Map<string, string>): void {
    if (this.depthLimit === undefined) return;
    for (const [levels, order] of [[bids, -1], [asks, 1]] as const) {
      if (levels.size <= this.depthLimit) continue;
      const prices = [...levels.keys()].sort((a, b) => order * new Decimal(a).cmp(b));
      for (const price of prices.slice(this.depthLimit)) levels.delete(price);
    }
  }

  private validateUpdateId(updateId: number): void {
    if (!Number.isSafeInteger(updateId) || updateId < 0) {
      throw new Error("Invalid order book update ID");
    }
  }

  private applyLevels(side: Map<string, string>, levels: PriceLevel[]): void {
    if (!Array.isArray(levels)) {
      throw new Error("Invalid order book levels");
    }

    for (const level of levels) {
      if (
        !level ||
        typeof level.price !== "string" ||
        typeof level.quantity !== "string"
      ) {
        throw new Error("Invalid order book price level");
      }

      let price: Decimal;
      let quantity: Decimal;

      try {
        price = new Decimal(level.price);
        quantity = new Decimal(level.quantity);
      } catch {
        throw new Error("Invalid order book price or quantity");
      }

      if (
        !price.isFinite() ||
        !quantity.isFinite() ||
        price.lte(0) ||
        quantity.lt(0)
      ) {
        throw new Error("Invalid order book price or quantity");
      }

      if (quantity.isZero()) {
        side.delete(level.price);
      } else {
        side.set(level.price, level.quantity);
      }
    }
  }

  getBids(limit = 10): PriceLevel[] {
    return [...this.bids.entries()]
      .map(([price, quantity]) => ({ price, quantity }))
      .sort((a, b) => new Decimal(b.price).comparedTo(new Decimal(a.price)))
      .slice(0, limit);
  }

  getAsks(limit = 10): PriceLevel[] {
    return [...this.asks.entries()]
      .map(([price, quantity]) => ({ price, quantity }))
      .sort((a, b) => new Decimal(a.price).comparedTo(new Decimal(b.price)))
      .slice(0, limit);
  }

  getBestBid(): PriceLevel | undefined {
    return this.getBids(1)[0];
  }

  getBestAsk(): PriceLevel | undefined {
    return this.getAsks(1)[0];
  }

  getSnapshot(limit = 100): OrderBookSnapshot | null {
    if (!this.valid) return null;

    return {
      bids: this.getBids(limit),
      asks: this.getAsks(limit),
      updateId: this.lastUpdateId,
    };
  }

  getUpdateId(): number {
    return this.lastUpdateId;
  }

  getLastUpdatedAt(): number {
    return this.lastUpdatedAt;
  }

  isValid(): boolean {
    return this.valid;
  }

  invalidate(): void {
    this.valid = false;
  }
}
