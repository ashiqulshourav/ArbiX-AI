// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { MarketSummary } from "../api";
import "../styles.css";
import { MarketRow } from "./MarketRow";

afterEach(cleanup);

const market: MarketSummary = {
  symbol: "BTC/USDT",
  baseAsset: "BTC",
  quoteAsset: "USDT",
  exchanges: {
    binance: {
      exchange: "binance",
      symbol: "BTC/USDT",
      exchangeSymbol: "BTCUSDT",
      baseAsset: "BTC",
      quoteAsset: "USDT",
      priceTickSize: "0.01",
    },
    bybit: {
      exchange: "bybit",
      symbol: "BTC/USDT",
      exchangeSymbol: "BTCUSDT",
      baseAsset: "BTC",
      quoteAsset: "USDT",
    },
  },
};

describe("market details interaction", () => {
  it("expands accessible exchange metadata and shows missing fields as not reported", async () => {
    const user = userEvent.setup();
    render(
      <table>
        <tbody>
          <MarketRow
            market={market}
            orderBooks={[]}
            orderBookStatusUnavailable={false}
          />
        </tbody>
      </table>,
    );

    const toggle = screen.getByRole("button", { name: "View details" });
    const detailsRow = document.getElementById(toggle.getAttribute("aria-controls") ?? "");
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(detailsRow?.hasAttribute("hidden")).toBe(true);

    await user.tab();
    expect(document.activeElement).toBe(toggle);
    await user.keyboard("{Enter}");

    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(detailsRow?.hasAttribute("hidden")).toBe(false);
    expect(screen.getByText("BTC/USDT market details")).toBeTruthy();
    expect(screen.getAllByText("Market metadata available")).toHaveLength(2);
    expect(screen.getAllByText("Metadata incomplete")).toHaveLength(2);
    expect(screen.getAllByText("Not reported").length).toBeGreaterThan(10);
    expect(screen.getAllByText("Order book unavailable")).toHaveLength(2);
    expect(screen.getByRole("button", { name: "Hide details" })).toBeTruthy();
    const detailsPanel = screen
      .getByRole("heading", { name: "BTC/USDT market details" })
      .closest(".market-details");
    if (!detailsPanel) throw new Error("Expanded market details panel was not rendered.");
    expect(getComputedStyle(detailsPanel).maxWidth).toBe("calc(100vw - 88px)");
  });

  it("brings expanded details into view on narrow screens", async () => {
    const originalWidth = Object.getOwnPropertyDescriptor(window, "innerWidth");
    const originalScrollIntoView = Object.getOwnPropertyDescriptor(
      HTMLElement.prototype,
      "scrollIntoView",
    );
    const scrollIntoView = vi.fn();
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 390 });
    Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
      configurable: true,
      value: scrollIntoView,
    });

    try {
      const user = userEvent.setup();
      render(
        <table>
          <tbody>
            <MarketRow
              market={market}
              orderBooks={[]}
              orderBookStatusUnavailable={false}
            />
          </tbody>
        </table>,
      );

      await user.click(screen.getByRole("button", { name: "View details" }));
      expect(scrollIntoView).toHaveBeenCalledWith({ block: "nearest", inline: "start" });
    } finally {
      if (originalWidth) {
        Object.defineProperty(window, "innerWidth", originalWidth);
      }
      if (originalScrollIntoView) {
        Object.defineProperty(
          HTMLElement.prototype,
          "scrollIntoView",
          originalScrollIntoView,
        );
      } else {
        delete (HTMLElement.prototype as Partial<HTMLElement>).scrollIntoView;
      }
    }
  });

  it("shows a valid order-book status with the API-reported age", async () => {
    const user = userEvent.setup();
    render(
      <table>
        <tbody>
          <MarketRow
            market={market}
            orderBooks={[
              {
                exchange: "binance",
                symbol: "BTC/USDT",
                valid: true,
                lastUpdatedAt: 1,
                ageMs: 125,
              },
            ]}
            orderBookStatusUnavailable={false}
          />
        </tbody>
      </table>,
    );

    await user.click(screen.getByRole("button", { name: "View details" }));

    expect(screen.getByText("Order book valid")).toBeTruthy();
    expect(screen.getByText("Reported age: 125 ms")).toBeTruthy();
    expect(screen.getByText("Order book unavailable")).toBeTruthy();
  });
});
