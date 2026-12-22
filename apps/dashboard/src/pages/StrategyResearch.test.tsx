// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { loadResearchWorkspace } from "../api";
import { SavedValidation } from "./StrategyResearch";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("saved research validation", () => {
  it("decodes actual samples and keeps shadow gains separate from operator approval", async () => {
    const evidence = { windows: 2, closed: 3, net: "0.12", expectancy: "0.04", worstDrawdown: "0.08", unresolved: 0 };
    const row = { instrumentId: "binance:spot:BTCUSDT", strategyId: "smc", heldOut: evidence, shadow: evidence,
      priorityScore: null, approval: "unapproved", catalogueEligible: false };
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({
      interactive: false, strategies: [], news: { sources: [], events: [] }, screen: null, run: null, comparisons: [], datasets: [],
      validation: { asOf: 1797968460000, windows: { complete: 2, planned: 3 }, shadowSessions: { complete: 1, planned: 1 },
        rows: [row, { ...row, instrumentId: "binance:spot:SOLUSDT", strategyId: "breakout", approval: "expired" }] },
    })));
    const workspace = await loadResearchWorkspace(new AbortController().signal);
    render(<SavedValidation value={workspace.validation} />);
    expect(screen.getByText(/Held-out windows 2\/3/)).toBeTruthy();
    expect(screen.getByText("No operator approval")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Instrument"), { target: { value: "binance:spot:SOLUSDT" } });
    expect(screen.getByText("Approval expired")).toBeTruthy();
    expect(screen.queryByText("No operator approval")).toBeNull();
  });
});
