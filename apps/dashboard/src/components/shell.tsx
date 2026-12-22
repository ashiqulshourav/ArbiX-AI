import { useEffect, useMemo, useRef, useState } from "react";
import { Link, Outlet, useLocation, useOutletContext } from "react-router-dom";
import {
  loadOverview,
  postEngineControl,
  EngineControlRequestError,
  type EngineControlAction,
  type EngineStatusPayload,
  type MarketExchangeId,
  type OverviewSnapshot,
} from "../api";
import { Icon, type IconName } from "./icons";
import { ExchangeStatus, StatusBadge } from "./ui";
import { SpotEngineControl, useTerminalProjection, type TerminalOutlet } from "../pages/TradingTerminal";

type NavigationItem = { label: string; path: string; icon: IconName };
const navigation: NavigationItem[] = [
  { label: "Home", path: "/", icon: "overview" },
  { label: "Markets", path: "/markets", icon: "markets" },
  { label: "Spot", path: "/spot", icon: "paper" },
  { label: "Futures", path: "/futures", icon: "activity" },
  { label: "Positions", path: "/positions", icon: "wallet" },
  { label: "Strategies", path: "/strategies", icon: "spark" },
  { label: "News", path: "/news", icon: "books" },
  { label: "Backtesting", path: "/backtesting", icon: "clock" },
  { label: "Performance", path: "/performance", icon: "activity" },
  { label: "Risk Management", path: "/risk", icon: "risk" },
  { label: "Settings", path: "/settings", icon: "system" },
];

const legacyNavigation: NavigationItem[] = [
  { label: "Arbitrage overview", path: "/overview", icon: "overview" },
  { label: "Exchange markets", path: "/legacy/markets", icon: "markets" },
  { label: "Arbitrage Scanner", path: "/scanner", icon: "scanner" },
  { label: "Order Books", path: "/order-books", icon: "books" },
  { label: "Paper Trading", path: "/paper-trading", icon: "paper" },
  { label: "Paper Execution Monitor", path: "/paper-execution", icon: "activity" },
  { label: "Arbitrage risk", path: "/legacy/risk", icon: "risk" },
  { label: "System Monitor", path: "/system", icon: "system" },
];

const exchanges: MarketExchangeId[] = ["binance", "bybit", "okx", "gate"];
const paperAutomationLabels = {
  disabled: "Disabled", idle: "Enabled for this launch", watching: "Watching books", rechecking: "Rechecking", paused: "Paused",
};

function useOverviewSnapshot(route: string | undefined, includeOpportunitySummary: boolean, enabled: boolean) {
  const [loaded, setLoaded] = useState<{
    route?: string; includeOpportunitySummary: boolean; snapshot: OverviewSnapshot; at: number;
  } | null>(null);
  const [refreshing, setRefreshing] = useState(true);
  const [refreshKey, setRefreshKey] = useState(0);
  const refreshWaiters = useRef<Array<() => void>>([]);

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    let timer: number | undefined;
    const controller = new AbortController();

    const refresh = async () => {
      setRefreshing(true);
      const next = await loadOverview(controller.signal, route, includeOpportunitySummary);
      if (!active) return;
      setLoaded({ route, includeOpportunitySummary, snapshot: next, at: Date.now() });
      setRefreshing(false);
      refreshWaiters.current.splice(0).forEach((resolve) => resolve());
      timer = window.setTimeout(() => void refresh(), 15_000);
    };

    void refresh();
    return () => {
      active = false;
      controller.abort();
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [refreshKey, route, includeOpportunitySummary, enabled]);

  const current = loaded?.route === route && loaded?.includeOpportunitySummary === includeOpportunitySummary ? loaded : null;
  return {
    snapshot: current?.snapshot ?? null,
    refreshing: refreshing || current === null,
    lastUpdated: current?.at ?? null,
    refresh: () =>
      new Promise<void>((resolve) => {
        refreshWaiters.current.push(resolve);
        setRefreshKey((key) => key + 1);
      }),
  };
}

function EngineControl({
  snapshot,
  refresh,
}: {
  snapshot: OverviewSnapshot | null;
  refresh: () => Promise<void>;
}) {
  const [pendingAction, setPendingAction] = useState<EngineControlAction | null>(null);
  const [emergencyPending, setEmergencyPending] = useState(false);
  const [commandError, setCommandError] = useState<string | null>(null);
  const [commandStatus, setCommandStatus] = useState<EngineStatusPayload | null>(null);
  const [stopConfirmationOpen, setStopConfirmationOpen] = useState(false);
  const commandInFlight = useRef(false);
  const emergencyInFlight = useRef(false);
  const latestCommand = useRef(0);
  const statusResource = snapshot?.status;
  const engineStatus = commandStatus ?? (statusResource?.error ? null : statusResource?.data ?? null);
  const masterState = engineStatus?.masterState ?? null;
  const emergencyStop = engineStatus?.emergencyStop;
  const paperAutomation = engineStatus?.paperAutomation;
  const readOnlyPreview = engineStatus?.readOnlyPreview === true;
  const hydrationBlocked = Boolean(engineStatus?.startupHydrationError);
  const stateLabel = engineStatus ? masterState ?? "Not reported" : !snapshot
    ? "Loading"
    : statusResource?.error
      ? "Unavailable"
      : "Not reported";
  const stateTone = masterState === "RUNNING"
    ? "positive"
    : masterState === "ERROR"
      ? "negative"
      : masterState === "STARTING" || masterState === "STOPPING"
        ? "warning"
        : "neutral";
  const canStart = masterState === "STOPPED" && !readOnlyPreview && engineStatus?.canStart !== false &&
    !emergencyStop && !pendingAction && !emergencyPending;
  const canStop =
    (masterState === "RUNNING" || masterState === "STARTING") &&
    !pendingAction &&
    !emergencyPending;
  const canReset = Boolean(emergencyStop && engineStatus?.canResetEmergencyStop) && !pendingAction && !emergencyPending;
  const valueText = (value: number | null | undefined) => {
    if (!engineStatus && !snapshot) return "Loading";
    if (!engineStatus && statusResource?.error) return "Unavailable";
    return value === null || value === undefined ? "Not reported" : value.toLocaleString();
  };
  const shutdownReason = engineStatus ? engineStatus.shutdownReason ?? "Not reported" : !snapshot
    ? "Loading"
    : statusResource?.error
      ? "Unavailable"
      : "Not reported";
  const executionReady = engineStatus ? String(engineStatus.executionReady) : !snapshot
    ? "Loading"
    : statusResource?.error
      ? "Unavailable"
      : "Not reported";

  const runCommand = async (action: EngineControlAction) => {
    const emergency = action === "emergency-stop";
    if (emergency ? emergencyInFlight.current : commandInFlight.current || emergencyInFlight.current) return;
    if (emergency) {
      emergencyInFlight.current = true;
      setEmergencyPending(true);
    } else {
      commandInFlight.current = true;
      setPendingAction(action);
    }
    const attempt = ++latestCommand.current;
    setCommandError(null);
    try {
      const result = await postEngineControl(action);
      if (attempt === latestCommand.current) setCommandStatus(result);
      if (emergency && !result.emergencyStop) {
        throw new Error("The API did not confirm the paper emergency stop.");
      }
      if (!emergency && result.masterState === "ERROR") {
        throw new Error(result.shutdownReason ?? "The engine reported ERROR.");
      }
    } catch (error) {
      if (attempt === latestCommand.current) {
        if (error instanceof EngineControlRequestError && error.status) setCommandStatus(error.status);
        setCommandError(error instanceof Error ? error.message : String(error));
      }
    }

    try {
      await refresh();
      if (attempt === latestCommand.current) setCommandStatus(null);
    } catch (error) {
      const refreshError = error instanceof Error ? error.message : String(error);
      if (attempt === latestCommand.current) {
        setCommandError((current) =>
          current ? `${current}\nDashboard refresh failed: ${refreshError}` : `Dashboard refresh failed: ${refreshError}`,
        );
      }
    } finally {
      if (emergency) {
        emergencyInFlight.current = false;
        setEmergencyPending(false);
      } else {
        commandInFlight.current = false;
        setPendingAction(null);
      }
    }
  };

  return (
    <>
      <section className="engine-control" aria-label="Engine Control">
        <div className="engine-control__summary">
          <div className="engine-control__state">
            <span className={`system-pulse system-pulse--${stateTone}`} />
            <span className="engine-control__label">Engine</span>
            <strong>{stateLabel}</strong>
            {readOnlyPreview && <StatusBadge tone="warning">Read-only preview</StatusBadge>}
          </div>
          <div className="engine-control__metrics">
            <span>Active: {valueText(hydrationBlocked ? null : engineStatus?.activeExecutionCount)}</span>
            <span>Unresolved: {valueText(hydrationBlocked ? null : engineStatus?.unresolvedExecutionCount)}</span>
            <span>executionReady: {executionReady}</span>
          </div>
          <div className="engine-control__shutdown">
            Shutdown reason: <span>{shutdownReason}</span>
          </div>
          {paperAutomation && (
            <div className="engine-control__shutdown">
              <strong>Paper automation · {paperAutomationLabels[paperAutomation.state]}</strong>
              {paperAutomation.state !== "disabled" && <span> · {paperAutomation.submissions} submitted</span>}
              {paperAutomation.lastEstimatedNetProfit !== null && <span> · Last estimate {paperAutomation.lastEstimatedNetProfit} USDT</span>}
              {paperAutomation.lastOutcome && <div>{paperAutomation.lastOutcome}</div>}
            </div>
          )}
          {emergencyStop ? (
            <div className="engine-control__shutdown" role="status">
              <strong>Emergency stop active</strong>
              {engineStatus?.shutdownInProgress ? " · Closing feeds" : ""}
              {!emergencyStop.persisted ? " · Restart lock unconfirmed" : ""}
            </div>
          ) : null}
          {emergencyStop && engineStatus?.emergencyResetBlockReason ? (
            <div className="engine-control__shutdown">{engineStatus.emergencyResetBlockReason}</div>
          ) : null}
        </div>
        <div className="engine-control__actions">
          <button
            type="button"
            className="engine-control__button engine-control__button--start"
            disabled={!canStart}
            onClick={() => void runCommand("start")}
          >
            {pendingAction === "start" ? "Starting..." : "Start"}
          </button>
          <button
            type="button"
            className="engine-control__button engine-control__button--stop"
            disabled={!canStop}
            onClick={() => setStopConfirmationOpen(true)}
          >
            {pendingAction === "stop" ? "Stopping..." : "Stop"}
          </button>
          {emergencyStop ? (
            <button
              type="button"
              className="engine-control__button"
              disabled={!canReset}
              onClick={() => void runCommand("reset-emergency-stop")}
            >
              {pendingAction === "reset-emergency-stop" ? "Resetting..." : "Reset emergency stop"}
            </button>
          ) : (
            <button
              type="button"
              className="engine-control__button engine-control__button--emergency"
          disabled={emergencyPending || engineStatus?.status === "not-initialized" || engineStatus?.canEmergencyStop === false}
              onClick={() => void runCommand("emergency-stop")}
            >
              {emergencyPending ? "Engaging..." : "Emergency stop"}
            </button>
          )}
        </div>
        {commandError ? (
          <div className="engine-control__error" role="alert">
            {commandError}
          </div>
        ) : null}
        {engineStatus?.controlWriteError ? (
          <div className="engine-control__error" role="alert">{engineStatus.controlWriteError}</div>
        ) : null}
        {engineStatus?.startupError && engineStatus.startupError !== commandError ? (
          <div className="engine-control__error" role="alert">{engineStatus.startupError}</div>
        ) : null}
        {snapshot && statusResource?.error ? (
          <div className="engine-control__error" role="alert">
            GET /status: {statusResource.error}
          </div>
        ) : null}
      </section>
      {stopConfirmationOpen ? (
        <div className="engine-control-dialog-backdrop">
          <div
            className="engine-control-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="engine-stop-dialog-title"
          >
            <h2 id="engine-stop-dialog-title">Stop the paper engine?</h2>
            <p>
              Graceful shutdown waits for active executions to resolve. It will not force-cancel them.
            </p>
            <div className="engine-control-dialog__metrics">
              <span>Active executions: {valueText(engineStatus?.activeExecutionCount)}</span>
              <span>Unresolved executions: {valueText(engineStatus?.unresolvedExecutionCount)}</span>
            </div>
            <div className="engine-control-dialog__actions">
              <button
                type="button"
                className="engine-control__button"
                onClick={() => setStopConfirmationOpen(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="engine-control__button engine-control__button--stop"
                disabled={!canStop}
                onClick={() => {
                  setStopConfirmationOpen(false);
                  void runCommand("stop");
                }}
              >
                Confirm stop
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}

export function DashboardShell({ terminalEnabled = false }: { terminalEnabled?: boolean }) {
  const location = useLocation();
  const path = location.pathname.toLowerCase().replace(/\/+$/, "") || "/";
  const canonical = path === "/terminal" ? "/" : path === "/terminal/positions" ? "/positions" : path;
  const workspace = terminalEnabled && navigation.some((item) => item.path === canonical);
  const scopedPath = path === "/overview" ? "/" : path === "/legacy/markets" ? "/markets" : path === "/legacy/risk" ? "/risk" : path;
  const route = workspace || scopedPath === "/paper-execution" ? "/paper-execution"
    : import.meta.env.VITE_LIGHTWEIGHT_POLLING === "1" ? scopedPath : undefined;
  const [profile, setProfile] = useState<"fixture" | "spot-paper">();
  const [offset, setOffset] = useState(0);
  const [chartId, setChartId] = useState<string>();
  const legacyEnabled = !terminalEnabled || (!workspace && profile !== "spot-paper") || profile === "fixture";
  const { snapshot, refreshing, lastUpdated, refresh } = useOverviewSnapshot(route, path === "/scanner" && legacyEnabled, legacyEnabled);
  const terminal = useTerminalProjection(terminalEnabled && (workspace || profile === "spot-paper" ||
    snapshot?.status.data?.status === "not-initialized"), canonical === "/positions" ? offset : undefined,
  canonical === "/positions" ? chartId : undefined);
  const projection = terminal.projection;
  const source = projection?.source;
  useEffect(() => {
    if (source) setProfile(source);
  }, [source]);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [light, setLight] = useState(() => localStorage.getItem("arbix-terminal-theme") === "light");
  const toggleTheme = () => {
    localStorage.setItem("arbix-terminal-theme", light ? "dark" : "light");
    setLight(!light);
  };
  const movePage = (next: number) => { setOffset(next); setChartId(undefined); };

  useEffect(() => {
    setMobileOpen(false);
  }, [location.pathname]);

  const legacyPage = legacyNavigation.find((item) => item.path === path);
  const activePage = navigation.find((item) => item.path === canonical) ?? legacyPage;
  const navLink = (item: NavigationItem) => (
    <Link key={item.path} to={item.path}
      className={`nav-link${item.path === canonical ? " nav-link--active" : ""}`}
      aria-current={item.path === canonical ? "page" : undefined}>
      <Icon name={item.icon} size={18} />
      <span>{item.label}</span>
      <span className="nav-link__active-mark" aria-hidden="true" />
    </Link>
  );
  const exchangeDetails = useMemo(() => {
    const bookResource = snapshot?.orderbooks;
    const books = bookResource?.data?.orderBooks ?? null;
    return exchanges.filter((exchange) => exchange !== "gate" ||
      snapshot?.status.data?.markets?.exchangeCounts.gate !== undefined ||
      books?.some((book) => book.exchange === exchange)).map((exchange) => {
      if (books === null) {
        return {
          exchange,
          detail: bookResource?.error
            ? "Order-book telemetry unavailable"
            : "Order-book telemetry not reported",
        };
      }
      const exchangeBooks = books.filter((book) => book.exchange === exchange);
      const validCount = exchangeBooks.filter((book) => book.valid).length;
      return {
        exchange,
        detail: `${validCount} valid · ${exchangeBooks.length} tracked books`,
      };
    });
  }, [snapshot]);

  return (
    <div className={`app-shell${light ? " app-shell--light" : ""}`}>
      {mobileOpen ? (
        <button
          className="mobile-backdrop"
          type="button"
          aria-label="Close navigation"
          onClick={() => setMobileOpen(false)}
        />
      ) : null}
      <aside className={`sidebar${mobileOpen ? " sidebar--open" : ""}`}>
        <div className="brand">
          <span className="brand__mark"><span /><span /><span /></span>
          <span className="brand__wordmark">ArbiX<span>-AI</span></span>
          {mobileOpen ? (
            <button
              className="icon-button sidebar__close"
              type="button"
              aria-label="Close navigation"
              onClick={() => setMobileOpen(false)}
            >
              <Icon name="close" />
            </button>
          ) : null}
        </div>

        <div className="sidebar__section-label">BINANCE WORKSPACE</div>
        <nav className="primary-nav" aria-label="Main navigation">
          {navigation.map(navLink)}
        </nav>

        <details className="sidebar__legacy" open={legacyPage ? true : undefined}>
          <summary>Legacy tools</summary>
          <nav className="primary-nav" aria-label="Legacy tools">{legacyNavigation.map(navLink)}</nav>
        </details>
        <div className="sidebar__paper-card">
          <div className="sidebar__paper-icon"><Icon name="shield" size={17} /></div>
          <div>
            <strong>Protected environment</strong>
            <p>Simulated execution only</p>
          </div>
          <StatusBadge tone="positive">Paper</StatusBadge>
        </div>
        <div className="sidebar__footer">
          <span>ARBIX-AI TERMINAL</span>
          <span>BINANCE SPOT / USDⓈ-M</span>
        </div>
      </aside>

      <div className="shell-main">
        <header className="topbar">
          <div className="topbar__leading">
            <button
              className="icon-button topbar__menu"
              type="button"
              aria-label="Open navigation"
              aria-expanded={mobileOpen}
              onClick={() => setMobileOpen(true)}
            >
              <Icon name="menu" />
            </button>
            <div className="breadcrumbs">
              <span>Terminal</span><span className="breadcrumbs__slash">/</span>
              <strong>{activePage?.label ?? "Home"}</strong>
            </div>
          </div>
          <div className="topbar__right">
            {!workspace && profile !== "spot-paper" && <div className="topbar__exchange-status" aria-label="Exchange book status">
              {exchangeDetails.map(({ exchange, detail }) => {
                return (
                  <ExchangeStatus
                    key={exchange}
                    exchange={exchange}
                    state="unknown"
                    detail={detail}
                    compact
                  />
                );
              })}
            </div>}
            {projection?.spotControl ? <SpotEngineControl control={projection.spotControl} stale={!!terminal.error} />
              : legacyEnabled && <EngineControl snapshot={snapshot} refresh={refresh} />}
            <StatusBadge tone={workspace && projection?.source === "fixture" ? "warning" : "teal"}>
              {workspace && projection?.source === "fixture" ? "DEMO DATA" : "PAPER MODE"}
            </StatusBadge>
            <button type="button" className="icon-button topbar__theme" aria-label={light ? "Switch to dark mode" : "Switch to light mode"}
              title={light ? "Switch to dark mode" : "Switch to light mode"} onClick={toggleTheme}><Icon name={light ? "clock" : "spark"} /></button>
          </div>
        </header>

        <main className="main-content">
          <Outlet context={{ snapshot, refreshing, lastUpdated, refresh,
            terminal, offset, chartId, movePage, selectChart: setChartId, light, toggleTheme } satisfies DashboardOutletContext & TerminalOutlet} />
        </main>
      </div>
    </div>
  );
}

export interface DashboardOutletContext {
  snapshot: OverviewSnapshot | null;
  refreshing: boolean;
  lastUpdated: number | null;
  refresh: () => Promise<void>;
}

export function useDashboardContext(): DashboardOutletContext {
  return useOutletContext<DashboardOutletContext>();
}
