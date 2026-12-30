import { OperatorTimestamp } from "../components/operator-time";
import { useEffect, useState } from "react";
import type { TerminalPaperFillPage, TerminalProduct, TerminalProjection } from "../../../../packages/shared-types/src/terminal";
import { TERMINAL_PAGE_SIZE } from "../../../../packages/shared-types/src/terminal";
import { loadPaperFills } from "../api";
import { ErrorState, SectionCard, StatusBadge } from "../components/ui";
import { display } from "./terminal-format";
import { PaperEquity, PaperPnl } from "./PaperEvidence";
import { BinanceAccount } from "./BinanceAccount";

export function ProductPerformance({ product, projection, stale, select }: {
  product: TerminalProduct; projection: TerminalProjection | null; stale: boolean; select?: (id: string) => void;
}) {
  const spot = product === "spot";
  const title = spot ? "Spot" : "USDⓈ-M Futures";
  const account = spot ? projection?.spot : projection?.futures;
  const workspace = projection?.workspace?.product === product ? projection.workspace : null;
  const calendar = workspace?.days[0]?.timeZone ?? (workspace ? "UTC" : null);
  const demo = projection?.source === "fixture";
  const positions = projection?.paperOverview?.open.filter((position) => position.product === product) ?? [];
  return <>
    <BinanceAccount key={product} product={product} />
    <SectionCard title={`${title} account`} subtitle={demo ? "DEMO DATA · Illustrative values" : "Separate simulated ledger · USDT"}
      action={<StatusBadge tone="warning">{stale ? "Stale snapshot" : demo ? "Demo" : account ? "Paper ledger" : "Unavailable"}</StatusBadge>}>
      <dl className="portfolio-summary">
        <div><dt>{spot ? "Paper available USDT" : "Paper wallet"}</dt><dd>{display(account?.balance)}</dd></div>
        {!spot && <div><dt>Paper available margin</dt><dd>{display(account?.availableMargin)}</dd></div>}
        <div><dt>Marked equity</dt><dd>{display(account?.equity)}</dd></div>
        <div><dt>Current unrealized P&L</dt><dd><PaperPnl value={account?.unrealizedPnl} /></dd></div>
        <div><dt>Today realized{calendar && ` · ${calendar}`}</dt><dd><PaperPnl value={workspace?.days[0]?.realizedNetPnl} /></dd></div>
        <div><dt>This month realized{calendar && ` · ${calendar}`}</dt><dd><PaperPnl value={workspace?.monthlyRealized} /></dd></div>
        <div><dt>Lifetime realized</dt><dd><PaperPnl value={account?.realizedPnl} /></dd></div>
        <div><dt>{spot ? "Lifetime trading fees" : "Lifetime simulated trading fees"}</dt><dd>{display(account?.tradingFees)}</dd></div>
        {!spot && <div><dt>Lifetime net funding</dt><dd><PaperPnl value={account?.fundingPnl} /></dd></div>}
      </dl>
    </SectionCard>
    <div className="terminal-accounts">
      <PaperEquity title={`${title} equity history`} points={workspace?.equity} />
      <SectionCard title={`Open ${spot ? "Spot" : "Futures"} positions`}>
        {positions.length ? <ul className="terminal-structure-events">{positions.map((row) => <li key={row.id}>
          <button className="refresh-button" type="button" onClick={() => select?.(row.id)}>{row.symbol} · {spot ? "Spot" : row.side}</button>
          <small>{display(row.quantity)} · <PaperPnl value={row.unrealizedPnl} /> USDT · {row.freshness}</small>
        </li>)}</ul> : <p>{demo ? "Paper positions are unavailable in preview." : "No open positions in this workspace."}</p>}
      </SectionCard>
    </div>
    <SectionCard title={`${title} daily performance`} subtitle={`${calendar ? `${calendar} · ` : ""}Realized receipts and closed positions · Last 31 days`}>
      {!workspace ? <p>Paper performance history is unavailable.</p> : <div className="table-scroll"><table className="data-table">
        <thead><tr><th>Date</th><th>Closes</th><th>Wins</th><th>Losses</th><th>Win rate</th><th>Realized net · USDT</th></tr></thead>
        <tbody>{workspace.days.map((day) => <tr key={day.calendarDate ?? day.utcDate}><td>{day.calendarDate ?? day.utcDate}</td><td>{day.total}</td><td>{day.profitable}</td>
          <td>{day.losing}</td><td>{day.winRate === null ? "Unavailable" : `${day.winRate}%`}</td><td><PaperPnl value={day.realizedNetPnl} /></td></tr>)}</tbody>
      </table></div>}
    </SectionCard>
  </>;
}

export function PaperFillHistory({ product }: { product: TerminalProduct }) {
  const [offset, setOffset] = useState(0);
  const [revision, refresh] = useState(0);
  const [result, setResult] = useState<{ page?: TerminalPaperFillPage | null; error?: string }>({});
  useEffect(() => {
    const pending = new AbortController();
    setResult({});
    void loadPaperFills(product, offset, pending.signal).then((page) => {
      if (!pending.signal.aborted) setResult({ page });
    }).catch((error: unknown) => {
      if (!pending.signal.aborted) setResult({ error: error instanceof Error ? error.message : "Fill history unavailable." });
    });
    return () => pending.abort();
  }, [product, offset, revision]);
  const { page, error } = result;
  return <SectionCard title="Historical paper receipts" action={<button type="button" className="refresh-button" onClick={() => refresh((n) => n + 1)}>Refresh receipts</button>}>
    {error ? <ErrorState title="Receipt history unavailable" message={error} /> : page === undefined ? <p>Loading receipts…</p>
      : !page?.rows.length ? <p>No persisted receipts on this page.</p> : <div className="table-scroll"><table className="data-table">
        <thead><tr><th>Time</th><th>Instrument</th><th>Receipt</th><th>Quantity</th><th>Price</th><th>Fee</th><th>Receipt net · USDT</th></tr></thead>
        <tbody>{page.rows.map((row, index) => <tr key={`${row.positionId}:${row.at}:${index}`}><td><OperatorTimestamp at={row.at} /></td>
          <td>{row.instrumentId.split(":")[2]}</td><td>{row.kind}</td><td>{display(row.quantity)}</td><td>{display(row.price)}</td>
          <td>{display(row.fee)} {row.feeAsset}</td><td><PaperPnl value={row.net} /></td></tr>)}</tbody>
      </table></div>}
    <div className="terminal-pagination">
      <button type="button" className="refresh-button" disabled={!offset} onClick={() => setOffset(Math.max(0, offset - TERMINAL_PAGE_SIZE))}>Previous receipts</button>
      <button type="button" className="refresh-button" disabled={page?.nextOffset == null}
        onClick={() => { if (page?.nextOffset != null) setOffset(page.nextOffset); }}>Next receipts</button>
    </div>
  </SectionCard>;
}
