import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { Icon, type IconName } from "./components/icons";
import { DashboardShell } from "./components/shell";
import { EmptyState, PageHeader, SectionCard } from "./components/ui";
import { Overview } from "./pages/Overview";

const upcomingPages: Array<{
  path: string;
  title: string;
  description: string;
  icon: IconName;
}> = [
  {
    path: "markets",
    title: "Markets",
    description: "Market discovery and mapped exchange coverage.",
    icon: "markets",
  },
  {
    path: "scanner",
    title: "Arbitrage Scanner",
    description: "Current scan results and eligibility diagnostics.",
    icon: "scanner",
  },
  {
    path: "order-books",
    title: "Order Books",
    description: "Exchange book freshness, validity, and depth.",
    icon: "books",
  },
  {
    path: "paper-trading",
    title: "Paper Trading",
    description: "Simulated execution history and cycle state.",
    icon: "paper",
  },
  {
    path: "risk",
    title: "Risk Management",
    description: "Paper risk limits, capital utilization, and unresolved cycles.",
    icon: "risk",
  },
  {
    path: "system",
    title: "System Monitor",
    description: "Engine lifecycle and adapter health telemetry.",
    icon: "system",
  },
];

function FoundationPage({
  title,
  description,
  icon,
}: {
  title: string;
  description: string;
  icon: IconName;
}) {
  return (
    <div className="overview-page">
      <PageHeader
        eyebrow="DASHBOARD FOUNDATION"
        title={title}
        description={description}
      />
      <SectionCard title={`${title} workspace`} subtitle="This route is active">
        <div className="foundation-placeholder">
          <span className="foundation-placeholder__icon"><Icon name={icon} size={22} /></span>
          <EmptyState
            title="Page implementation is out of scope for this phase"
            description="Navigation and direct URLs are working. Detailed page workflows are intentionally reserved for a later phase."
          />
          <span className="foundation-placeholder__note">No trading controls are available.</span>
        </div>
      </SectionCard>
    </div>
  );
}

export function App() {
  return (
    <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <Routes>
        <Route element={<DashboardShell />}>
          <Route index element={<Overview />} />
          {upcomingPages.map((page) => (
            <Route
              key={page.path}
              path={page.path}
              element={
                <FoundationPage
                  title={page.title}
                  description={page.description}
                  icon={page.icon}
                />
              }
            />
          ))}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </BrowserRouter>
  );
}
