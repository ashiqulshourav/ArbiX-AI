import { useEffect, useState } from "react";
import { Link, Outlet, useLocation } from "react-router-dom";
import { TERMINAL_PAGE_PATHS, type TerminalInterval, type TerminalSection } from "../../../../packages/shared-types/src/terminal";
import { Icon, type IconName } from "./icons";
import { StatusBadge } from "./ui";
import { SpotEngineControl, useTerminalProjection, type TerminalOutlet } from "../pages/TradingTerminal";
import { TradingSessionControl } from "../pages/TradingSessionControl";

type NavigationItem = { label: string; section: TerminalSection; icon: IconName };
const navigation: NavigationItem[] = [
  { label: "Home", section: "home", icon: "overview" },
  { label: "Markets", section: "markets", icon: "markets" },
  { label: "Spot", section: "spot", icon: "paper" },
  { label: "Futures", section: "futures", icon: "activity" },
  { label: "Positions", section: "positions", icon: "wallet" },
  { label: "Strategies", section: "strategies", icon: "spark" },
  { label: "News", section: "news", icon: "books" },
  { label: "Backtesting", section: "backtesting", icon: "clock" },
  { label: "Performance", section: "performance", icon: "activity" },
  { label: "Risk Management", section: "risk", icon: "risk" },
  { label: "Settings", section: "settings", icon: "system" },
];

export function DashboardShell() {
  const location = useLocation();
  const path = location.pathname.toLowerCase().replace(/\/+$/, "") || "/";
  const activePage = navigation.find((item) => TERMINAL_PAGE_PATHS[item.section] === path);
  const [page, setPage] = useState({ path, offset: 0 });
  const [chart, setChart] = useState<{ path: string; id: string }>();
  const [interval, setInterval] = useState<TerminalInterval>("1m");
  const [chartRevision, setChartRevision] = useState(0);
  const positions = activePage?.section === "positions";
  const futures = activePage?.section === "futures";
  const product = activePage?.section === "spot" ? "spot" : futures ? "usdm" : undefined;
  const offset = page.path === path ? page.offset : 0;
  const selected = chart?.path === path && (positions || product) ? chart.id : undefined;
  const terminal = useTerminalProjection(true, positions || product ? offset : undefined, selected, interval, chartRevision, product);
  const projection = terminal.projection;
  const [mobileOpen, setMobileOpen] = useState(false);
  const [light, setLight] = useState(() => localStorage.getItem("arbix-terminal-theme") === "light");
  const toggleTheme = () => {
    localStorage.setItem("arbix-terminal-theme", light ? "dark" : "light");
    setLight(!light);
  };
  const movePage = (next: number) => { setPage({ path, offset: next }); setChart(undefined); };
  useEffect(() => { setMobileOpen(false); }, [location.pathname]);
  const navLink = (item: NavigationItem) => (
    <Link key={item.section} to={TERMINAL_PAGE_PATHS[item.section]}
      className={item === activePage ? "nav-link nav-link--active" : "nav-link"}
      aria-current={item === activePage ? "page" : undefined}>
      <Icon name={item.icon} size={18} />
      <span>{item.label}</span>
      <span className="nav-link__active-mark" aria-hidden="true" />
    </Link>
  );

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
            {projection?.session ? <TradingSessionControl session={projection.session} stale={!!terminal.error} />
              : projection?.spotControl ? <SpotEngineControl control={projection.spotControl} stale={!!terminal.error} shared={!!projection.futuresControl} />
              : projection?.futuresControl ? <SpotEngineControl product="usdm" control={projection.futuresControl} stale={!!terminal.error} />
                : projection?.source === "fixture" && <StatusBadge>Read-only · STOPPED</StatusBadge>}
            <StatusBadge tone={projection?.source === "fixture" ? "warning" : "teal"}>
              {projection?.source === "fixture" ? "DEMO DATA" : "PAPER MODE"}
            </StatusBadge>
            <button type="button" className="icon-button topbar__theme" aria-label={light ? "Switch to dark mode" : "Switch to light mode"}
              title={light ? "Switch to dark mode" : "Switch to light mode"} onClick={toggleTheme}><Icon name={light ? "clock" : "spark"} /></button>
          </div>
        </header>

        <main className="main-content">
          <Outlet context={{ terminal, offset, chartId: selected, movePage, selectChart: (id) => setChart(id === undefined ? undefined : { path, id }),
            interval, setInterval, refreshChart: () => setChartRevision((value) => value + 1),
            light, toggleTheme } satisfies TerminalOutlet} />
        </main>
      </div>
    </div>
  );
}
