import { Decimal } from "decimal.js";
import type { EngineDatabase } from "./database.js";

type Connection = EngineDatabase["connection"];

export function readPaperCycleCursor(connection: Connection): bigint {
  return connection.prepare("SELECT COALESCE(MAX(rowid), 0) FROM execution_cycles")
    .safeIntegers().pluck().get() as bigint;
}

/** Read paired fills and completed recoveries that durably settled during the session. */
export function readSettledSessionPnl(connection: Connection, after: bigint) {
  const rows = connection.prepare(`
    SELECT cycle.resolution, context.realized_pnl_recorded AS recovery_net,
      buy.filled_quote_amount AS buy_cost, sell.filled_quote_amount AS sell_revenue,
      buy.fee_quote_value AS buy_fee, sell.fee_quote_value AS sell_fee
    FROM execution_cycles AS cycle
    JOIN execution_context AS context ON context.cycle_id = cycle.id
    JOIN capital_reservations AS hold ON hold.execution_id = cycle.id
    LEFT JOIN execution_legs AS buy ON buy.cycle_id = cycle.id AND buy.leg = 'buy'
    LEFT JOIN execution_legs AS sell ON sell.cycle_id = cycle.id AND sell.leg = 'sell'
    WHERE cycle.rowid > ? AND cycle.status = 'resolved'
      AND cycle.resolution IN ('paired-fill', 'recovered')
      AND context.reservation_released = 1 AND hold.status = 'RELEASED' AND hold.released_at IS NOT NULL
      AND hold.quote_asset = 'USDT'
  `).iterate(after) as IterableIterator<{
    resolution: "paired-fill" | "recovered";
    recovery_net: string;
    buy_cost: string | null;
    sell_revenue: string | null;
    buy_fee: string | null;
    sell_fee: string | null;
  }>;
  let cycles = 0;
  let netProfit = new Decimal(0);
  for (const { resolution, recovery_net, buy_cost, sell_revenue, buy_fee, sell_fee } of rows) {
    let pnl: Decimal;
    if (resolution === "paired-fill") {
      if (buy_cost === null || sell_revenue === null || buy_fee === null || sell_fee === null) {
        throw new Error("Settled paper cycle is missing a leg.");
      }
      // The success-only trade list can omit a settled paired loss.
      pnl = new Decimal(sell_revenue).minus(buy_cost).minus(buy_fee).minus(sell_fee);
    } else {
      pnl = new Decimal(recovery_net);
    }
    if (!pnl.isFinite()) throw new Error("Invalid settled paper P&L.");
    netProfit = netProfit.plus(pnl);
    cycles++;
  }
  return { cycles, netProfit: netProfit.toString() };
}
