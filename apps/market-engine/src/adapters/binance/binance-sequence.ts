import { OrderBook } from "../../orderbook/order-book.js";

export interface BinanceDepthEvent {
  e: "depthUpdate";
  E: number;
  s: string;
  U: number;
  u: number;
  b: [string, string][];
  a: [string, string][];
}

export function replayBinanceDepthEvents(
  book: OrderBook,
  events: BinanceDepthEvent[],
): boolean {
  const sortedEvents = [...events].sort((a, b) => a.U - b.U);

  for (const event of sortedEvents) {
    const currentId = book.getUpdateId();

    // Ignore events already included in the current book.
    if (event.u <= currentId) continue;

    // Detect missing or non-overlapping updates.
    if (event.U > currentId + 1 || event.u < currentId + 1) {
      return false;
    }

    book.applyUpdate(
      event.b.map(([price, quantity]) => ({ price, quantity })),
      event.a.map(([price, quantity]) => ({ price, quantity })),
      event.u,
    );
  }

  return true;
}
