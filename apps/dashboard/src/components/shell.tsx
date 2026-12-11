import { useEffect, useMemo, useState } from "react";
import { NavLink, Outlet, useLocation, useOutletContext } from "react-router-dom";
import { loadOverview, type ExchangeId, type OverviewSnapshot } from "../api";
import { Icon, type IconName } from "./icons";
import { ExchangeStatus, StatusBadge } from "./ui";

const navigation: Array<{ label: string; path: string; icon: IconName }> = [
  { label: "Overview", path: "/", icon: "overview" },
  { label: "Markets", path: "/markets", icon: "markets" },
  { label: "Arbitrage Scanner", path: "/scanner", icon: "scanner" },
  { label: "Order Books", path: "/order-books", icon: "books" },
  { label: "Paper Trading", path: "/paper-trading", icon: "paper" },
  { label: "Risk Management", path: "/risk", icon: "risk" },
  { label: "System Monitor", path: "/system", icon: "system" },
];

const exchanges: ExchangeId[] = ["binance", "bybit", "okx"];

function useOverviewSnapshot() {
  const [snapshot, setSnapshot] = useState<OverviewSnapshot | null>(null);
  const [refreshing, setRefreshing] = useState(true);
  const [lastUpdated, setLastUpdated] = useState<number | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    let active = true;
    let timer: number | undefined;
    const controller = new AbortController();

    const refresh = async () => {
      setRefreshing(true);
      const next = await loadOverview(controller.signal);
      if (!active) return;
      setSnapshot(next);
      setLastUpdated(Date.now());
      setRefreshing(false);
      timer = window.setTimeout(() => void refresh(), 15_000);
    };

    void refresh();
    return () => {
      active = false;
      controller.abort();
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [refreshKey]);

  return {
    snapshot,
    refreshing,
    lastUpdated,
    refresh: () => setRefreshKey((key) => key + 1),
  };
}

export function DashboardShell() {
  const { snapshot, refreshing, lastUpdated, refresh } = useOverviewSnapshot();
  const [mobileOpen, setMobileOpen] = useState(false);
  const location = useLocation();

  useEffect(() => {
    setMobileOpen(false);
  }, [location.pathname]);

  const activePage = navigation.find((item) => item.path === location.pathname);
  const engineStatus = snapshot?.status.data;
  const engineState = engineStatus
    ? engineStatus.masterState ?? engineStatus.status.toUpperCase()
    : null;
  const systemTone = engineState === "RUNNING"
    ? "positive"
    : engineState === "ERROR"
      ? "negative"
      : engineState
        ? "warning"
        : "neutral";
  const exchangeDetails = useMemo(() => {
    const bookResource = snapshot?.orderbooks;
    const books = bookResource?.data?.orderBooks ?? null;
    return exchanges.map((exchange) => {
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
    <div className="app-shell">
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
          <button
            className="icon-button sidebar__close"
            type="button"
            aria-label="Close navigation"
            onClick={() => setMobileOpen(false)}
          >
            <Icon name="close" />
          </button>
        </div>

        <div className="sidebar__section-label">WORKSPACE</div>
        <nav className="primary-nav" aria-label="Main navigation">
          {navigation.map((item) => (
            <NavLink
              key={item.path}
              to={item.path}
              end={item.path === "/"}
              className={({ isActive }) => `nav-link${isActive ? " nav-link--active" : ""}`}
            >
              <Icon name={item.icon} size={18} />
              <span>{item.label}</span>
              {item.path === "/" ? <span className="nav-link__active-mark" /> : null}
            </NavLink>
          ))}
        </nav>

        <div className="sidebar__spacer" />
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
          <span>FOUNDATION · 5.1</span>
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
              <strong>{activePage?.label ?? "Overview"}</strong>
            </div>
          </div>
          <div className="topbar__right">
            <div className="topbar__exchange-status" aria-label="Exchange book status">
              {exchanges.map((exchange) => {
                const detail = exchangeDetails.find((item) => item.exchange === exchange);
                return (
                  <ExchangeStatus
                    key={exchange}
                    exchange={exchange}
                    state="unknown"
                    detail={detail?.detail ?? "No book telemetry"}
                    compact
                  />
                );
              })}
            </div>
            <span className="topbar__divider" />
            <div className="topbar__system">
              <span className={`system-pulse system-pulse--${systemTone}`} />
              <span>{engineState ?? "API status unavailable"}</span>
            </div>
            <StatusBadge tone="teal">PAPER MODE</StatusBadge>
          </div>
        </header>

        <main className="main-content">
          <Outlet context={{ snapshot, refreshing, lastUpdated, refresh }} />
        </main>
      </div>
    </div>
  );
}

export interface DashboardOutletContext {
  snapshot: OverviewSnapshot | null;
  refreshing: boolean;
  lastUpdated: number | null;
  refresh: () => void;
}

export function useDashboardContext(): DashboardOutletContext {
  return useOutletContext<DashboardOutletContext>();
}
