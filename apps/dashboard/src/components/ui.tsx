import type { ReactNode } from "react";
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
