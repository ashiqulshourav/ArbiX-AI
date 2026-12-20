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

type BookLevel = PriceLevel & { priceValue: Decimal };
type LevelChange = { price: string; level: BookLevel | null };

// Book prices are positive and finite. Compare Decimal's normalized representation
// directly because comparedTo copies the right-hand Decimal and its digits.
function compareBookPrices(left: Decimal, right: Decimal): number {
  if (left.e !== right.e) return left.e - right.e;
  const length = Math.min(left.d.length, right.d.length);
  for (let index = 0; index < length; index++) {
    const difference = left.d[index]! - right.d[index]!;
    if (difference !== 0) return difference;
  }
  return left.d.length - right.d.length;
}

export class OrderBook {
  private bids = new Map<string, BookLevel>();
  private asks = new Map<string, BookLevel>();

  private lastUpdateId = 0;
  private lastUpdatedAt = 0;
  private valid = false;
  private updateListeners?: Set<() => void>;

  constructor(private readonly depthLimit?: number) {}

  loadSnapshot(snapshot: OrderBookSnapshot, observedAt = Date.now()): void {
    this.validateUpdateId(snapshot.updateId);

    const nextBids = new Map<string, BookLevel>();
    const nextAsks = new Map<string, BookLevel>();

    this.applyLevels(nextBids, this.parseLevels(snapshot.bids));
    this.applyLevels(nextAsks, this.parseLevels(snapshot.asks));
    this.trimDepth(nextBids, nextAsks);

    this.bids = nextBids;
    this.asks = nextAsks;

    this.lastUpdateId = snapshot.updateId;
    this.lastUpdatedAt = observedAt;
    this.valid = true;
    this.notifyUpdate();
  }

  applyUpdate(bids: PriceLevel[], asks: PriceLevel[], updateId: number, observedAt = Date.now()): void {
    if (!this.valid) {
      throw new Error("Cannot update an invalid order book");
    }

    this.validateUpdateId(updateId);

    // Validate both sides before mutating either side of the published book.
    const bidChanges = this.parseLevels(bids);
    const askChanges = this.parseLevels(asks);
    this.applyLevels(this.bids, bidChanges);
    this.applyLevels(this.asks, askChanges);
    this.trimDepth(this.bids, this.asks);

    this.lastUpdateId = updateId;
    this.lastUpdatedAt = observedAt;
    this.notifyUpdate();
  }

  onUpdate(listener: () => void): () => void {
    const listeners = this.updateListeners ??= new Set();
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
      if (listeners.size === 0 && this.updateListeners === listeners) this.updateListeners = undefined;
    };
  }

  private notifyUpdate(): void {
    if (!this.updateListeners) return;
    for (const listener of this.updateListeners) listener();
  }

  private trimDepth(bids: Map<string, BookLevel>, asks: Map<string, BookLevel>): void {
    if (this.depthLimit === undefined) return;
    for (const [levels, order] of [[bids, -1], [asks, 1]] as const) {
      if (levels.size <= this.depthLimit) continue;
      for (const { price } of this.sortedLevels(levels, order).slice(this.depthLimit)) levels.delete(price);
    }
  }

  private validateUpdateId(updateId: number): void {
    if (!Number.isSafeInteger(updateId) || updateId < 0) {
      throw new Error("Invalid order book update ID");
    }
  }

  private parseLevels(levels: PriceLevel[]): LevelChange[] {
    if (!Array.isArray(levels)) {
      throw new Error("Invalid order book levels");
    }

    const changes: LevelChange[] = [];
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

      changes.push({
        price: level.price,
        level: quantity.isZero() ? null : { price: level.price, quantity: level.quantity, priceValue: price },
      });
    }
    return changes;
  }

  private applyLevels(side: Map<string, BookLevel>, changes: LevelChange[]): void {
    for (const { price, level } of changes) {
      if (level === null) side.delete(price);
      else side.set(price, level);
    }
  }

  private sortedLevels(side: Map<string, BookLevel>, order: 1 | -1): BookLevel[] {
    return [...side.values()].sort((a, b) => order * compareBookPrices(a.priceValue, b.priceValue));
  }

  getBids(limit = 10): PriceLevel[] {
    return this.sortedLevels(this.bids, -1).slice(0, limit).map(({ price, quantity }) => ({ price, quantity }));
  }

  getAsks(limit = 10): PriceLevel[] {
    return this.sortedLevels(this.asks, 1).slice(0, limit).map(({ price, quantity }) => ({ price, quantity }));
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
