import { Decimal } from "decimal.js";
import { expect, it } from "vitest";
import { terminalInstrumentId, TERMINAL_PAGE_SIZE, type TerminalProjection } from "@arbix/shared-types";
import { buildApiApp } from "./app.js";
import { terminalFixture } from "./terminal-fixture.js";

it("serves one read-only channel with bounded pages and distinct instruments across 100 fixture positions", async () => {
  const app = buildApiApp();
  try {
    const collected: string[] = [];
    let offset: number | null = 0;
    while (offset !== null) {
      const url: string = `/terminal?offset=${offset}`;
      const reply = await app.inject({ method: "GET", url });
      expect(reply.statusCode).toBe(200);
      expect(reply.headers["cache-control"]).toBe("no-store");
      const { source, positions, chart }: TerminalProjection = reply.json();
      expect(source).toBe("fixture");
      expect(chart).toBeUndefined();
      expect(positions?.total).toBe(100);
      expect(positions?.rows.length).toBeLessThanOrEqual(TERMINAL_PAGE_SIZE);
      for (const position of positions!.rows) {
        collected.push(position.id);
        expect(position.instrumentId).toBe(terminalInstrumentId(position.product, position.symbol));
        expect(position.stopLoss).toBeTruthy();
      }
      offset = positions!.nextOffset;
    }
    expect(new Set(collected).size).toBe(100);
    expect(terminalInstrumentId("spot", "BTCUSDT")).not.toBe(terminalInstrumentId("usdm", "BTCUSDT"));
    expect((await app.inject({ method: "GET", url: "/terminal?offset=-1" })).statusCode).toBe(400);
    expect((await app.inject({ method: "GET", url: "/terminal?chart=account" })).statusCode).toBe(400);
    expect((await app.inject({ method: "POST", url: "/terminal" })).statusCode).toBe(404);
    const chart = (await app.inject({ method: "GET", url: "/terminal?offset=0&chart=fixture-2" })).json<TerminalProjection>().chart;
    expect(chart?.instrumentId).toBe("binance:usdm:BTCUSDT");
    expect(chart?.candles).toHaveLength(24);
    expect(chart?.overlays.map(({ kind }) => kind)).toEqual(["entry", "exit", "sl", "tp"]);
  } finally {
    await app.close();
  }
});

it("reconciles the two fixture books while preserving stale and unavailable valuations", () => {
  const fresh = terminalFixture(16_000);
  expect(fresh.positions).toBeNull();
  expect(fresh.spot).toMatchObject({ balance: "12", equity: "20.9", availableMargin: null, fundingPnl: "0" });
  expect(fresh.futures).toMatchObject({ balance: "14", equity: "14", availableMargin: "6", fundingPnl: "-0.01" });
  expect(fresh.total).toEqual({ equity: "34.9", realizedPnl: "0.08", unrealizedPnl: "0", freshness: "fresh" });
  const stale = terminalFixture(17_000, 0);
  expect(stale.total.freshness).toBe("stale");
  expect(stale.total.equity).toBe(new Decimal(stale.spot.equity!).plus(stale.futures.equity!).toString());
  expect(stale.positions!.rows.find((row) => row.freshness === "stale")?.mark).not.toBeNull();
  const unavailable = terminalFixture(18_000, 0);
  expect(unavailable.futures.balance).toBe("14");
  expect(unavailable.total).toMatchObject({ equity: null, unrealizedPnl: null, freshness: "unavailable" });
  expect(unavailable.positions!.rows.find((row) => row.freshness === "unavailable")).toMatchObject({
    instrumentId: "binance:usdm:BTCUSDT", mark: null, exposure: null, unrealizedPnl: null,
  });
});
