import { setTimeout as delay } from "node:timers/promises";
import { futuresFeeSymbol } from "../config/futures-fees.js";
import { takeBinanceReadOnlyAccount } from "./binance-read-only-account.js";

const symbols = process.argv.slice(2);
if (!symbols.length || symbols.length > 3 || new Set(symbols).size !== symbols.length || !symbols.every(futuresFeeSymbol)) {
  console.error("Provide one to three distinct USDⓈ-M USDT symbols.");
  process.exitCode = 1;
} else {
  const reader = takeBinanceReadOnlyAccount(process.env, true);
  try {
    for (const [index, symbol] of symbols.entries()) {
      if (index) await delay(15_100);
      const view = await reader.refresh("usdm", symbol);
      const account = view.state === "fresh" && view.snapshot?.product === "usdm" ? view.snapshot : null;
      // Emit only scoped evidence. The console does not expose balances, holdings, or egress details.
      const commission = account?.commission;
      const bracket = account?.bracket;
      console.log(JSON.stringify({ symbol, state: view.state, observedAt: view.observedAt,
        commission: commission?.symbol === symbol ? { maker: commission.standard.maker, taker: commission.standard.taker } : null,
        bracket: bracket?.symbol === symbol ? bracket : null,
        issue: !bracket ? view.reason ?? account?.notes.find((note) => note.startsWith("Futures symbol leverage brackets")) ??
          "Reviewed bracket is unavailable." : null }));
      if (!account || !bracket) { process.exitCode = 1; break; }
    }
  } catch {
    console.error("Read-only Futures review could not complete. Check the local opt-in, credentials and Binance cooldown.");
    process.exitCode = 1;
  } finally { await reader.close(); }
}
