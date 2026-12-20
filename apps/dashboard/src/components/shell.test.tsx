// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useNavigate } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EngineStatusPayload, OverviewSnapshot } from "../api";
import { EngineControlRequestError, loadOverview, postEngineControl } from "../api";
import "../styles.css";
import { DashboardShell } from "./shell";

vi.mock("../api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../api")>();
  return {
    ...actual,
    loadOverview: vi.fn(),
    postEngineControl: vi.fn(),
  };
});

afterEach(cleanup);

function engineStatus(
  masterState: string,
  overrides: Partial<EngineStatusPayload> = {},
): EngineStatusPayload {
  return {
    status: masterState.toLowerCase(),
    masterState,
    mode: "paper-only",
    executionReady: false,
    activeExecutionCount: 2,
    unresolvedExecutionCount: 1,
    startupError: null,
    shutdownReason: null,
    configuredAdapters: 3,
    markets: null,
    ...overrides,
  };
}

function snapshot(status: EngineStatusPayload): OverviewSnapshot {
  return {
    health: { data: null, error: null },
    status: { data: status, error: null },
    markets: { data: null, error: null },
    orderbooks: { data: { orderBooks: [] }, error: null },
    risk: { data: null, error: null },
    portfolio: { data: { trades: [], portfolio: null }, error: null },
    capital: { data: null, error: null },
    arbitrage: { data: null, error: null },
  };
}

function NavigationHistoryControls() {
  const navigate = useNavigate();
  return (
    <div>
      <button onClick={() => navigate("/scanner")}>Go to scanner</button>
      <button onClick={() => navigate(-1)}>Browser back</button>
      <button onClick={() => navigate(1)}>Browser forward</button>
    </div>
  );
}

function renderShell(initialPath = "/", withHistoryControls = false) {
  return render(
    <MemoryRouter
      initialEntries={[initialPath]}
      future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
    >
      <Routes>
        <Route element={<DashboardShell />}>
          <Route index element={<div>Dashboard route</div>} />
          <Route path="markets" element={<div>Markets route</div>} />
          <Route path="scanner" element={<div>Scanner route</div>} />
          <Route path="risk" element={<div>Risk route</div>} />
        </Route>
      </Routes>
      {withHistoryControls ? <NavigationHistoryControls /> : null}
    </MemoryRouter>,
  );
}

const mockLoadOverview = vi.mocked(loadOverview);
const mockPostEngineControl = vi.mocked(postEngineControl);

beforeEach(() => {
  mockLoadOverview.mockReset();
  mockPostEngineControl.mockReset();
  mockLoadOverview.mockResolvedValue(snapshot(engineStatus("RUNNING")));
  mockPostEngineControl.mockImplementation(async (action) =>
    engineStatus(action === "start" ? "RUNNING" : "STOPPED"),
  );
});

describe("DashboardShell engine controls", () => {
  it("shows paper automation and its latest estimate in the engine controls", async () => {
    mockLoadOverview.mockResolvedValue(snapshot(engineStatus("RUNNING", {
      paperAutomation: { state: "paused", submissions: 1, lastEstimatedNetProfit: "0.28", lastOutcome: "Paper leg unresolved." },
    })));
    renderShell();
    expect(await screen.findByText("Paper automation · Paused")).toBeTruthy();
    expect(screen.getByText(/Last estimate 0\.28 USDT/)).toBeTruthy();
    expect(screen.getByText("Paper leg unresolved.")).toBeTruthy();
  });

  it("aborts previous page polling and refreshes the active page in lightweight mode", async () => {
    vi.stubEnv("VITE_LIGHTWEIGHT_POLLING", "1");
    try {
      renderShell("/risk");
      await waitFor(() => expect(mockLoadOverview).toHaveBeenCalledWith(expect.any(AbortSignal), "/risk", false));
      const [priorSignal] = mockLoadOverview.mock.calls[0]!;
      fireEvent.click(screen.getByRole("link", { name: "Arbitrage Scanner" }));
      await waitFor(() => expect(mockLoadOverview).toHaveBeenLastCalledWith(expect.any(AbortSignal), "/scanner", true));
      expect(priorSignal?.aborted).toBe(true);
    } finally {
      cleanup();
      vi.unstubAllEnvs();
    }
  });

  it("shows writer-lock startup failure without a latch or confirmed execution counts", async () => {
    mockLoadOverview.mockResolvedValue(snapshot(engineStatus("ERROR", {
      startupError: "Startup recovery failed: Database already has a writer lock.",
      startupHydrationError: "Database already has a writer lock.",
      emergencyStop: null,
      shutdownReason: null,
      canStart: false,
      canEmergencyStop: false,
      canResetEmergencyStop: false,
    })));
    renderShell();
    expect((await screen.findByRole("alert")).textContent).toContain("Database already has a writer lock");
    expect(screen.getByText("Active: Not reported")).toBeTruthy();
    expect(screen.getByText("Unresolved: Not reported")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Emergency stop" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByText(/Restart lock unconfirmed/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Reset emergency stop" })).toBeNull();
  });

  it("marks the directly loaded route active and follows browser back and forward", () => {
    renderShell("/risk");
    const riskLink = screen.getByRole("link", { name: "Risk Management" });
    expect(riskLink.className).toContain("nav-link--active");
    expect(riskLink.querySelector(".nav-link__active-mark")).not.toBeNull();
    expect(screen.getByRole("link", { name: "Overview" }).className)
      .not.toContain("nav-link--active");

    cleanup();
    renderShell("/", true);
    fireEvent.click(screen.getByRole("button", { name: "Go to scanner" }));
    expect(screen.getByRole("link", { name: "Arbitrage Scanner" }).className)
      .toContain("nav-link--active");
    fireEvent.click(screen.getByRole("button", { name: "Browser back" }));
    expect(screen.getByRole("link", { name: "Overview" }).className)
      .toContain("nav-link--active");
    fireEvent.click(screen.getByRole("button", { name: "Browser forward" }));
    expect(screen.getByRole("link", { name: "Arbitrage Scanner" }).className)
      .toContain("nav-link--active");
  });

  it("only renders the mobile close control while the mobile menu is open", () => {
    const { container } = renderShell();
    expect(container.querySelector(".sidebar__close")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Open navigation" }));
    const closeButton = container.querySelector<HTMLButtonElement>(".sidebar__close");
    expect(closeButton).not.toBeNull();
    fireEvent.click(closeButton!);
    expect(container.querySelector(".sidebar__close")).toBeNull();
  });

  it("shows status details and refreshes the shared snapshot after Start", async () => {
    mockLoadOverview
      .mockResolvedValueOnce(snapshot(engineStatus("STOPPED")))
      .mockResolvedValueOnce(snapshot(engineStatus("RUNNING")));
    renderShell();

    await screen.findByText("STOPPED");
    expect(screen.getByText("Active: 2")).toBeTruthy();
    expect(screen.getByText("Unresolved: 1")).toBeTruthy();
    expect(screen.getByText("executionReady: false")).toBeTruthy();
    expect(screen.getByText(/Shutdown reason:/).textContent).toContain("Not reported");
    fireEvent.click(screen.getByRole("button", { name: "Start" }));

    await waitFor(() => expect(mockPostEngineControl).toHaveBeenCalledWith("start"));
    await screen.findByText("RUNNING");
    await waitFor(() => expect(mockLoadOverview).toHaveBeenCalledTimes(2));
  });

  it("requires confirmation before Stop and refreshes to the confirmed stopped state", async () => {
    mockLoadOverview
      .mockResolvedValueOnce(snapshot(engineStatus("RUNNING")))
      .mockResolvedValueOnce(snapshot(engineStatus("STOPPED", {
        activeExecutionCount: 0,
        unresolvedExecutionCount: 0,
        shutdownReason: "Graceful shutdown complete.",
      })));
    renderShell();

    await screen.findByText("RUNNING");
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    expect(screen.getByRole("dialog").textContent).toContain(
      "will not force-cancel them",
    );
    expect(mockPostEngineControl).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm stop" }));

    await waitFor(() => expect(mockPostEngineControl).toHaveBeenCalledWith("stop"));
    await screen.findByText("STOPPED");
    expect(screen.getByText(/Shutdown reason:/).textContent).toContain(
      "Graceful shutdown complete.",
    );
    await waitFor(() => expect(mockLoadOverview).toHaveBeenCalledTimes(2));
  });

  it("disables controls and prevents duplicate submissions while a command is pending", async () => {
    let resolveCommand: ((status: EngineStatusPayload) => void) | undefined;
    mockLoadOverview
      .mockResolvedValueOnce(snapshot(engineStatus("STOPPED")))
      .mockResolvedValueOnce(snapshot(engineStatus("RUNNING")));
    mockPostEngineControl.mockReturnValue(new Promise((resolve) => {
      resolveCommand = resolve;
    }));
    renderShell();

    await screen.findByText("STOPPED");
    const startButton = screen.getByRole("button", { name: "Start" });
    const stopButton = screen.getByRole("button", { name: "Stop" });
    fireEvent.click(startButton);

    expect((startButton as HTMLButtonElement).disabled).toBe(true);
    expect((stopButton as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText("Starting...")).toBeTruthy();
    expect(mockPostEngineControl).toHaveBeenCalledTimes(1);

    resolveCommand?.(engineStatus("RUNNING"));
    await waitFor(() => expect(mockLoadOverview).toHaveBeenCalledTimes(2));
    await screen.findByText("RUNNING");
  });

  it("shows shutdown failures and does not offer a restart after ERROR", async () => {
    mockLoadOverview
      .mockResolvedValueOnce(snapshot(engineStatus("RUNNING")))
      .mockResolvedValueOnce(snapshot(engineStatus("ERROR", {
        activeExecutionCount: 1,
        unresolvedExecutionCount: 1,
        shutdownReason: "Adapter shutdown failed.",
      })));
    mockPostEngineControl.mockRejectedValue(
      new Error("POST /control/stop: Adapter shutdown failed. (HTTP 503)."),
    );
    renderShell();

    await screen.findByText("RUNNING");
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm stop" }));

    expect((await screen.findByRole("alert")).textContent).toContain(
      "POST /control/stop: Adapter shutdown failed. (HTTP 503).",
    );
    await screen.findByText("ERROR");
    expect((screen.getByRole("button", { name: "Start" }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: "Stop" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/Shutdown reason:/).textContent).toContain(
      "Adapter shutdown failed.",
    );
    await waitFor(() => expect(mockLoadOverview).toHaveBeenCalledTimes(2));
  });

  it.each(["STARTING", "STOPPING"] as const)("shows %s without enabling conflicting controls", async (state) => {
    mockLoadOverview.mockResolvedValue(snapshot(engineStatus(state)));
    renderShell();

    await screen.findByText(state);
    expect((screen.getByRole("button", { name: "Start" }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: "Stop" }) as HTMLButtonElement).disabled).toBe(
      state === "STOPPING",
    );
  });

  it("can emergency stop during a pending graceful stop and keeps unresolved exposure visible", async () => {
    const latched = engineStatus("ERROR", {
      emergencyStop: { trigger: "operator", activatedAt: 1, persisted: true },
      activeExecutionCount: 0, unresolvedExecutionCount: 1,
      canStart: false, canResetEmergencyStop: false,
    });
    let finishStop!: (status: EngineStatusPayload) => void;
    mockLoadOverview.mockResolvedValueOnce(snapshot(engineStatus("RUNNING"))).mockResolvedValue(snapshot(latched));
    mockPostEngineControl.mockImplementation((action) => action === "stop"
      ? new Promise((resolve) => { finishStop = resolve; })
      : Promise.resolve(latched));
    renderShell();

    await screen.findByText("RUNNING");
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm stop" }));
    const emergency = screen.getByRole("button", { name: "Emergency stop" });
    expect((emergency as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(emergency);
    fireEvent.click(emergency);

    await screen.findByText("Emergency stop active");
    expect(screen.getByText("Unresolved: 1")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Reset emergency stop" }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: "Start" }) as HTMLButtonElement).disabled).toBe(true);
    finishStop(latched);
    await waitFor(() => expect(mockLoadOverview).toHaveBeenCalledTimes(3));
    expect(mockPostEngineControl.mock.calls).toEqual([["stop"], ["emergency-stop"]]);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("requires a separate Start after a safe emergency reset", async () => {
    const stopped = engineStatus("STOPPED", {
      emergencyStop: null, canStart: true, activeExecutionCount: 0, unresolvedExecutionCount: 0,
    });
    mockLoadOverview.mockResolvedValueOnce(snapshot(engineStatus("ERROR", {
      emergencyStop: { trigger: "interrupted", activatedAt: 1, persisted: true },
      canResetEmergencyStop: true, activeExecutionCount: 0, unresolvedExecutionCount: 0,
    }))).mockResolvedValue(snapshot(stopped));
    mockPostEngineControl.mockResolvedValue(stopped);
    renderShell();

    await screen.findByText("Emergency stop active");
    fireEvent.click(screen.getByRole("button", { name: "Reset emergency stop" }));
    await screen.findByText("STOPPED");
    await waitFor(() => expect((screen.getByRole("button", { name: "Start" }) as HTMLButtonElement).disabled).toBe(false));
    expect(mockPostEngineControl.mock.calls).toEqual([["reset-emergency-stop"]]);
  });

  it("shows the confirmed in-process latch and write failure even while telemetry refresh is pending", async () => {
    const error = engineStatus("ERROR", {
      emergencyStop: { trigger: "operator", activatedAt: 1, persisted: false },
      canStart: false, canResetEmergencyStop: false,
      unresolvedExecutionCount: 1,
    });
    mockLoadOverview.mockResolvedValueOnce(snapshot(engineStatus("RUNNING")))
      .mockReturnValueOnce(new Promise(() => {}));
    mockPostEngineControl.mockRejectedValue(new EngineControlRequestError("The latch write failed.", error));
    renderShell();

    await screen.findByText("RUNNING");
    fireEvent.click(screen.getByRole("button", { name: "Emergency stop" }));
    await screen.findByText("Emergency stop active");
    expect(screen.getByText(/Restart lock unconfirmed/)).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toContain("The latch write failed.");
    expect((screen.getByRole("button", { name: "Start" }) as HTMLButtonElement).disabled).toBe(true);
  });
});
