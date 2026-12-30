import { OperatorTimestamp } from "../components/operator-time";
import type { FuturesCapitalScreen, FuturesDataDiagnostic } from "../../../../packages/shared-types/src/futures-observation";

const labels: Record<FuturesCapitalScreen["reasonCodes"][number], string> = {
  "unsupported-contract": "Requires a trading USDT-margined perpetual.",
  "trading-rules-unavailable": "Trading rules or legal quantity grid unavailable.",
  "stale-screen": "Public rules or price screen expired.",
  "price-unavailable": "Current bid, ask or mark unavailable.",
  "fee-unavailable": "Applicable taker fee unavailable.",
  "depth-insufficient": "Best bid or ask lacks the minimum size.",
  "spread-too-wide": "Spread exceeds 25 bps.",
  "turnover-insufficient": "Verified 24h turnover is below 10 million USDT or unavailable.",
  "funding-unavailable": "Current funding estimate or schedule unavailable.",
  "funding-too-high": "Indicative funding exceeds the observation limit.",
  "gross-cap-exceeded": "Minimum gross notional exceeds 50 USDT.",
  "margin-budget-exceeded": "Minimum fee-inclusive cash exceeds 20 USDT at 1×.",
  "stressed-loss-exceeded": "Estimated stressed loss exceeds 0.50 USDT.",
  "operator-policy-blocked": "Settings exclude this instrument or its costs exceed an operator limit.",
};

export function FuturesCapital({ screen, now = Date.now() }: { screen?: FuturesCapitalScreen; now?: number }) {
  if (!screen) return <small>Capital screen unavailable.</small>;
  if (screen.expiresAt !== undefined && screen.expiresAt <= now) return <small>Capital screen expired.</small>;
  const money = (value: string | null) => value === null ? "Unavailable" : `${value} USDT`;
  return <details open={screen.state !== "compatible"}>
    <summary>{screen.state === "compatible" ? "Capital-compatible · observation" :
      screen.state === "rejected" ? "Capital screen rejected" : "Capital screen unavailable"}</summary>
    <dl>
      <div><dt>Minimum quantity</dt><dd>{screen.quantity ?? "Unavailable"}</dd></div>
      <div><dt>Minimum notional</dt><dd>{money(screen.notional)}</dd></div>
      <div><dt>Estimated initial margin at 1×</dt><dd>{money(screen.initialMargin)}</dd></div>
      <div><dt>Margin, fees and funding reserve</dt><dd>{money(screen.requiredCash)}</dd></div>
      <div><dt>Estimated round-trip fees</dt><dd>{money(screen.roundTripFees)}</dd></div>
      <div><dt>Estimated stressed loss</dt><dd>{money(screen.stressedLoss)}</dd></div>
    </dl>
    <small>Public estimates. Maintenance margin and liquidation require fresh bracket evidence.</small>
    {!!screen.reasonCodes.length && <ul>{screen.reasonCodes.map((reason) => <li key={reason}>{labels[reason]}</li>)}</ul>}
  </details>;
}

export function FuturesDataIssues({ items }: { items: readonly FuturesDataDiagnostic[] }) {
  return items.length ? <ul>{items.map((item) => <li key={item.endpoint}>
    {item.symbol} · {item.endpoint} · {item.failure}{item.status === undefined ? "" : ` · HTTP ${item.status}`} · <OperatorTimestamp at={item.at} />
  </li>)}</ul> : null;
}
