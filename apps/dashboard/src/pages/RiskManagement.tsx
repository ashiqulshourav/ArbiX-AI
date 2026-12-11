import { useDashboardContext } from "../components/shell";
import {
  EmptyState,
  ErrorState,
  LoadingState,
  MetricCard,
  PageHeader,
  SectionCard,
  StatusBadge,
} from "../components/ui";
import { Icon } from "../components/icons";

export function RiskManagement() {
  const { snapshot, refresh } = useDashboardContext();
  const riskResource = snapshot?.risk;
  const capitalResource = snapshot?.capital;
  const risk = riskResource?.data && !riskResource.error ? riskResource.data : null;
  const capital =
    capitalResource?.data && !capitalResource.error
      ? capitalResource.data
      : null;
  const loading = snapshot === null;
  const riskValue = (value: string | number | undefined) =>
    value === undefined ? (loading ? "Loading" : "Unavailable") : value;

  return (
    <div className="overview-page risk-page">
      <PageHeader
        eyebrow="RISK MONITORING"
        title="Risk Management"
        description="Read-only monitoring of API-reported risk and capital-protection values. This page does not change risk settings."
        action={
          <button
            type="button"
            className="refresh-button"
            onClick={refresh}
            aria-label="Refresh risk data"
          >
            <Icon name="refresh" size={15} />
            <span>Refresh</span>
          </button>
        }
      />

      <div className="risk-mode">
        <StatusBadge tone="teal">PAPER MODE</StatusBadge>
        <span>Monitoring only · no risk or capital controls</span>
      </div>

      <div className="risk-status-grid" role="group" aria-label="Independent risk states">
        <SectionCard
          title="Risk pause status"
          subtitle="Reported by the risk endpoint."
          className="risk-status-card"
        >
          <div className="risk-status-value">
            <StatusBadge tone={risk?.paused ? "warning" : "neutral"}>
              {risk ? (risk.paused ? "Paused" : "Not paused") : riskValue(undefined)}
            </StatusBadge>
            <span>
              {risk
                ? "Risk pause state as reported by the API."
                : "Pause status is not available."}
            </span>
          </div>
        </SectionCard>

        <SectionCard
          title="Cooldown status"
          subtitle="Reported independently from the pause state."
          className="risk-status-card"
        >
          <div className="risk-status-value">
            <StatusBadge tone={risk?.coolingDown ? "warning" : "neutral"}>
              {risk ? (risk.coolingDown ? "Cooling down" : "Not cooling down") : riskValue(undefined)}
            </StatusBadge>
            <span>
              {risk?.coolingDown
                ? `Remaining cooldown: ${risk.remainingCooldownMs} ms`
                : risk
                  ? "No active cooldown is reported."
                  : "Cooldown status is not available."}
            </span>
          </div>
        </SectionCard>
      </div>

      <SectionCard
        title="Daily risk metrics"
        subtitle="Values are shown as supplied by the risk endpoint; P&L denomination is not reported."
        className="risk-metrics-section"
      >
        <section className="metric-grid metric-grid--four" aria-label="Daily risk metrics">
          <MetricCard
            label="Daily net P&L"
            value={riskValue(risk?.dailyNetProfit)}
            note="API value; denomination not reported."
            icon="activity"
          />
          <MetricCard
            label="Risk date (API-reported)"
            value={riskValue(risk?.date)}
            note="Date supplied by the risk endpoint."
            icon="clock"
          />
          <MetricCard
            label="Daily trade count"
            value={risk ? risk.dailyTradeCount.toLocaleString() : riskValue(undefined)}
            note="Count supplied by the risk endpoint."
            icon="paper"
          />
          <MetricCard
            label="Remaining cooldown"
            value={
              risk
                ? risk.coolingDown
                  ? `${risk.remainingCooldownMs} ms`
                  : "Not active"
                : riskValue(undefined)
            }
            note="Shown only when the API reports an active cooldown."
            icon="clock"
            tone="amber"
          />
        </section>
        {loading ? <LoadingState label="Loading risk metrics" /> : null}
        {snapshot && riskResource?.error ? (
          <ErrorState title="Risk data unavailable" message={riskResource.error} />
        ) : null}
        {snapshot && !riskResource?.error && !risk ? (
          <EmptyState
            title="Risk metrics unavailable"
            description="The risk endpoint did not report an initialized risk status."
          />
        ) : null}
      </SectionCard>

      <SectionCard
        title="Capital protection"
        subtitle="Raw active-limit and exposure values from the capital endpoint; no remaining-capital or utilization values are derived."
        className="risk-capital-section"
      >
        <section className="risk-capital-grid" aria-label="Capital protection metrics">
          <MetricCard
            label="Active global capital limit"
            value={capital?.activeGlobalCapitalLimit ?? riskValue(undefined)}
            note="Exact value supplied by the capital endpoint."
            icon="shield"
          />
          <MetricCard
            label="Active global exposure"
            value={capital?.activeGlobalExposure ?? riskValue(undefined)}
            note="Exact value supplied by the capital endpoint."
            icon="wallet"
          />
        </section>
        {loading ? <LoadingState label="Loading capital protection data" /> : null}
        {snapshot && capitalResource?.error ? (
          <ErrorState title="Capital data unavailable" message={capitalResource.error} />
        ) : null}
        {snapshot && !capitalResource?.error && !capital ? (
          <EmptyState
            title="Capital status unavailable"
            description="The capital endpoint did not report an initialized capital status."
          />
        ) : null}
      </SectionCard>
    </div>
  );
}
