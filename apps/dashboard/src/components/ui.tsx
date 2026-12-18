import type { ReactNode } from "react";
import type { MarketExchangeId } from "../api";
import { Icon, type IconName } from "./icons";

export type BadgeTone = "positive" | "warning" | "negative" | "neutral" | "teal";

export function StatusBadge({
  children,
  tone = "neutral",
  title,
}: {
  children: ReactNode;
  tone?: BadgeTone;
  title?: string;
}) {
  return (
    <span className={`status-badge status-badge--${tone}`} title={title}>
      {children}
    </span>
  );
}

export function MetricCard({
  label,
  value,
  note,
  icon,
  tone = "teal",
}: {
  label: string;
  value: ReactNode;
  note: ReactNode;
  icon: IconName;
  tone?: "teal" | "green" | "blue" | "amber" | "violet";
}) {
  return (
    <article className={`metric-card metric-card--${tone}`}>
      <div className="metric-card__top">
        <span className="metric-card__label">{label}</span>
        <span className="metric-card__icon"><Icon name={icon} size={17} /></span>
      </div>
      <div className="metric-card__value">{value}</div>
      <div className="metric-card__note">{note}</div>
    </article>
  );
}

export function PageHeader({
  eyebrow,
  title,
  description,
  action,
}: {
  eyebrow: string;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="page-header">
      <div>
        <div className="eyebrow">{eyebrow}</div>
        <h1>{title}</h1>
        <p>{description}</p>
      </div>
      {action ? <div className="page-header__action">{action}</div> : null}
    </div>
  );
}

export function SectionCard({
  title,
  subtitle,
  action,
  children,
  className = "",
}: {
  title: string;
  subtitle?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`section-card ${className}`}>
      <div className="section-card__header">
        <div>
          <h2>{title}</h2>
          {subtitle ? <p>{subtitle}</p> : null}
        </div>
        {action ? <div className="section-card__action">{action}</div> : null}
      </div>
      {children}
    </section>
  );
}

export function EmptyState({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  return (
    <div className="empty-state">
      <span className="empty-state__icon"><Icon name="activity" size={19} /></span>
      <div>
        <strong>{title}</strong>
        <p>{description}</p>
      </div>
    </div>
  );
}

export function LoadingState({ label = "Loading live data" }: { label?: string }) {
  return (
    <div className="loading-state" role="status">
      <span className="loading-state__spinner" />
      <span>{label}</span>
    </div>
  );
}

export function ErrorState({
  title = "Data unavailable",
  message,
}: {
  title?: string;
  message: string;
}) {
  return (
    <div className="error-state" role="alert">
      <span className="error-state__mark">!</span>
      <div>
        <strong>{title}</strong>
        <p>{message}</p>
      </div>
    </div>
  );
}

export function ChartContainer({
  children,
  caption,
}: {
  children: ReactNode;
  caption: string;
}) {
  return (
    <div className="chart-container">
      {children}
      <p className="chart-container__caption">{caption}</p>
    </div>
  );
}

export interface TableColumn<Row> {
  key: string;
  heading: string;
  render: (row: Row) => ReactNode;
  align?: "left" | "right";
}

export function DataTable<Row>({
  columns,
  rows,
  rowKey,
  emptyTitle,
  emptyDescription,
}: {
  columns: TableColumn<Row>[];
  rows: Row[];
  rowKey: (row: Row) => string;
  emptyTitle: string;
  emptyDescription: string;
}) {
  if (rows.length === 0) {
    return <EmptyState title={emptyTitle} description={emptyDescription} />;
  }
  return (
    <div className="table-scroll">
      <table className="data-table">
        <thead>
          <tr>
            {columns.map((column) => (
              <th
                key={column.key}
                className={column.align === "right" ? "align-right" : undefined}
                scope="col"
              >
                {column.heading}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={rowKey(row)}>
              {columns.map((column) => (
                <td
                  key={column.key}
                  className={column.align === "right" ? "align-right" : undefined}
                >
                  {column.render(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function ExchangeStatus({
  exchange,
  state,
  detail,
  compact = false,
}: {
  exchange: MarketExchangeId;
  state: "connected" | "disconnected" | "unknown";
  detail: string;
  compact?: boolean;
}) {
  const label = exchange === "gate" ? "Gate.io" : exchange === "okx" ? "OKX" : exchange[0].toUpperCase() + exchange.slice(1);
  const tone: BadgeTone = state === "connected"
    ? "positive"
    : state === "disconnected"
      ? "negative"
      : "neutral";
  return (
    <div
      className={`exchange-status${compact ? " exchange-status--compact" : ""}`}
      title={detail}
    >
      <span className={`exchange-status__dot exchange-status__dot--${state}`} />
      <div className="exchange-status__copy">
        <strong>{label}</strong>
        {!compact ? <span>{detail}</span> : null}
      </div>
      <StatusBadge tone={tone}>
        {state === "unknown" ? "Unreported" : state}
      </StatusBadge>
    </div>
  );
}

