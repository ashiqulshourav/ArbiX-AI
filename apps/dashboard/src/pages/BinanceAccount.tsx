import { OperatorTimestamp } from "../components/operator-time";
import { useEffect, useMemo, useRef, useState } from "react";
import { TERMINAL_FUTURES_CHART_SYMBOLS, type BinanceAccountSnapshot, type BinanceReadOnlyAccountView,
  type TerminalProduct } from "../../../../packages/shared-types/src/terminal";
import { diagnoseBinanceAccount, loadBinanceAccount } from "../api";
import { ErrorState, SectionCard, StatusBadge } from "../components/ui";
import { useEvidenceTime } from "./useEvidenceTime";

const pageSize = 24;
const hasNonzeroDigits = (value: string) => /^[+-]?[0.]*[1-9]/.test(value);

function AccountPnl({ value }: { value: string }) {
  const tone = value.startsWith("-") ? "loss" : "gain";
  return <span className={hasNonzeroDigits(value) ? `paper-pnl paper-pnl--${tone}` : undefined}>{value}</span>;
}

function pageOffset(page: number, records: number) {
  return Math.min(page, Math.max(0, Math.ceil(records / pageSize) - 1)) * pageSize;
}

function AccountPagination({ offset, records, setPage }: { offset: number; records: number; setPage: (page: number) => void }) {
  if (records <= pageSize) return null;
  return <div className="terminal-pagination">
    <span>{offset + 1}–{Math.min(offset + pageSize, records)} of {records}</span>
    <button type="button" className="refresh-button" disabled={!offset} onClick={() => setPage(offset / pageSize - 1)}>Previous</button>
    <button type="button" className="refresh-button" disabled={offset + pageSize >= records} onClick={() => setPage(offset / pageSize + 1)}>Next</button>
  </div>;
}

function AccountAssets({ snapshot }: { snapshot: BinanceAccountSnapshot }) {
  const [page, setPage] = useState(0);
  const [includeZero, setIncludeZero] = useState(false);
  const { assets } = snapshot;
  const spot = snapshot.product === "spot";
  const holdings = useMemo(() => assets?.filter((row) => hasNonzeroDigits(row.total) ||
    ("initialMargin" in row && hasNonzeroDigits(row.initialMargin))) ?? [], [assets]);
  if (!assets?.length) return <p>{assets ? "Binance returned no asset rows." : "Futures asset balances unavailable."}</p>;
  const visible = includeZero ? assets : holdings;
  const offset = pageOffset(page, visible.length);
  return <>
    <label><input type="checkbox" checked={includeZero} onChange={(event) => { setIncludeZero(event.target.checked); setPage(0); }} />
      {spot ? " Show zero-balance assets" : " Show assets with zero wallet balance and zero initial margin"}</label>
    {!visible.length ? <p>{spot ? "No nonzero Spot asset balances." : "No nonzero Futures wallet balances or initial margin."}</p> :
      <div className="table-scroll"><table className="data-table" aria-label={spot ? "Spot asset balances" : "Futures asset balances"}>
        <thead><tr><th>Asset</th><th>Available</th><th>{spot ? "Locked" : "Initial margin"}</th>
          <th>{spot ? "Total" : "Wallet total"}</th></tr></thead>
        <tbody>{visible.slice(offset, offset + pageSize).map((row) => <tr key={row.asset}>
          <td>{row.asset}</td><td>{row.available}</td><td>{"locked" in row ? row.locked : row.initialMargin}</td><td>{row.total}</td>
        </tr>)}</tbody>
      </table></div>}
    <AccountPagination offset={offset} records={visible.length} setPage={setPage} />
  </>;
}

function FuturesPositionRows({ snapshot }: { snapshot: Extract<BinanceAccountSnapshot, { product: "usdm" }> }) {
  const [page, setPage] = useState(0);
  const records = snapshot.positions.length;
  const offset = pageOffset(page, records);
  if (!records) return <p>Binance reported no open USDⓈ-M positions.</p>;
  return <>
    <div className="table-scroll"><table className="data-table">
      <thead><tr><th>Contract</th><th>Position side</th><th>Position amount</th><th>Notional</th><th>Initial margin</th>
        <th>Maintenance margin</th><th>Isolated wallet</th><th>Unrealized P&L</th></tr></thead>
      <tbody>{snapshot.positions.slice(offset, offset + pageSize).map((row) => <tr key={`${row.symbol}:${row.positionSide}`}>
        <td>{row.symbol}</td><td>{row.positionSide === "BOTH" ? row.positionAmount.startsWith("-") ? "Short · one-way" : "Long · one-way" : row.positionSide}</td>
        <td>{row.positionAmount}</td><td>{row.notional}</td><td>{row.initialMargin}</td><td>{row.maintenanceMargin}</td>
        <td>{row.isolatedWallet}</td><td><AccountPnl value={row.unrealizedPnl} /></td>
      </tr>)}</tbody>
    </table></div>
    <AccountPagination offset={offset} records={records} setPage={setPage} />
  </>;
}

export function BinanceAccount({ product, slim = false }: { product: TerminalProduct; slim?: boolean }) {
  const [view, setView] = useState<BinanceReadOnlyAccountView>();
  const [busy, setBusy] = useState<"refresh" | "diagnostic" | null>(null);
  const [error, setError] = useState<string>();
  const inFlight = useRef<AbortController | null>(null);
  useEffect(() => {
    const session = new AbortController();
    void loadBinanceAccount(product, session.signal).then((account) => { if (!session.signal.aborted) setView(account); })
      .catch((problem: unknown) => {
        if (!session.signal.aborted) setError(problem instanceof Error ? problem.message : "Binance account status unavailable.");
      });
    return () => { session.abort(); inFlight.current?.abort(); };
  }, [product]);
  const requestAccount = async (action: "refresh" | "diagnostic", symbol?: string) => {
    if (!view?.refreshEnabled || inFlight.current) return;
    const request = new AbortController();
    inFlight.current = request;
    setBusy(action); setError(undefined);
    try {
      const signal = AbortSignal.any([request.signal, AbortSignal.timeout(19_000)]);
      const account = action === "diagnostic" ? await diagnoseBinanceAccount(product, signal)
        : await loadBinanceAccount(product, signal, symbol ? { symbol } : {});
      if (!request.signal.aborted) setView(account);
    } catch (problem) {
      if (!request.signal.aborted) setError(problem instanceof Error ? problem.message :
        action === "diagnostic" ? "Binance connectivity diagnostic unavailable." : "Binance account refresh unavailable.");
    } finally { inFlight.current = null; if (!request.signal.aborted) setBusy(null); }
  };
  const refresh = (symbol: string) => requestAccount("refresh", symbol);
  const diagnose = () => requestAccount("diagnostic");
  const now = useEvidenceTime(view?.expiresAt == null ? undefined : [{ expiresAt: view.expiresAt }]);
  const state = view?.state === "fresh" && view.expiresAt !== null && view.expiresAt <= now ? "stale" : view?.state ?? "unavailable";
  const snapshot = view?.snapshot;
  const availableUsdt = state === "fresh" ? snapshot?.availableUsdt : null;
  const futures = snapshot?.product === "usdm" ? snapshot : null;
  const commission = state === "fresh" ? snapshot?.commission : null;
  const bracket = state === "fresh" ? futures?.bracket : null;
  const selectedFee = view?.futuresPaperFee;
  const paperFee = selectedFee?.kind === "account-verified" && (!commission || (selectedFee.expiresAt ?? 0) <= now) ?
    view?.futuresFallbackFee : selectedFee;
  const staleDetail = state === "stale" ? " Refresh the stale account snapshot." : "";
  const title = product === "spot" ? "Binance Spot account" : "Binance USDⓈ-M account";
  const marginUnit = futures?.marginMode === "single-asset" ? "USDT" : futures?.marginMode === "multi-asset" ? "USD equivalent" : "unit unverified";
  return <SectionCard title={title} subtitle="Actual Binance data · Read-only access"
    action={<StatusBadge tone={state === "fresh" ? "teal" : "warning"}>{view ? state : "Checking profile"}</StatusBadge>}>
    {view?.refreshEnabled && <form className="terminal-catalogue-filters" onSubmit={(event) => {
      event.preventDefault();
      void refresh(String(new FormData(event.currentTarget).get("symbol") ?? "").trim().toUpperCase());
    }}>
      {!slim && (product === "usdm" ? <>
        <label>Contract for commission and leverage brackets<input name="symbol" defaultValue={TERMINAL_FUTURES_CHART_SYMBOLS[0]}
          list="binance-account-contracts" required maxLength={28} pattern="[A-Za-z0-9]{1,24}[Uu][Ss][Dd][Tt]" /></label>
        <datalist id="binance-account-contracts">{TERMINAL_FUTURES_CHART_SYMBOLS.map((symbol) => <option key={symbol} value={symbol} />)}</datalist>
      </> : <label>Symbol for fees<input name="symbol" placeholder="Optional · BTCUSDT" maxLength={28}
        pattern="[A-Za-z0-9]{1,24}[Uu][Ss][Dd][Tt]" /></label>)}
      <button type="submit" className="refresh-button" disabled={busy !== null}>{busy === "refresh" ? "Reading Binance…" : "Refresh Binance account"}</button>
    </form>}
    {view?.refreshEnabled && <div className="terminal-catalogue-filters">
      <button type="button" className="refresh-button" disabled={busy !== null} onClick={() => void diagnose()}>
        {busy === "diagnostic" ? "Checking public egress IP…" : "Check public egress IP"}</button>
      <span>One unauthenticated public lookup. ArbiX never changes Binance permissions or IP restrictions.</span>
    </div>}
    {error && <ErrorState title="Account request did not complete" message={error} />}
    {view?.connectivity && <div className="account-connectivity-diagnostic">
      <p><strong>Binance API connectivity diagnostic</strong> · {view.connectivity.trigger === "binance-2015" ?
        "Triggered by Binance code -2015" : "Requested by operator"} · Checked <OperatorTimestamp at={view.connectivity.checkedAt} /></p>
      {view.connectivity.egressIp ? <p>Current public egress IP: <code>{view.connectivity.egressIp}</code></p>
        : <p>Public egress IP unavailable: {view.connectivity.issue}</p>}
      <p><strong>Allowlist and permission warning:</strong> {view.connectivity.warning}</p>
    </div>}
    {state !== "fresh" && <p>{view?.reason ?? (state === "stale" ? "Snapshot expired. Refresh for current balances." : "Binance account snapshot unavailable.")}</p>}
    {view?.observedAt != null && <p>Observed <OperatorTimestamp at={view.observedAt} />{state === "stale" ? " · Stale snapshot" : ""}</p>}
    <dl className="portfolio-summary">
      <div><dt>Verified available USDT for allocation</dt><dd>{availableUsdt ?? "Unavailable"}</dd></div>
      {!slim && futures && <>
        <div><dt>Wallet balance · {marginUnit}</dt><dd>{futures.walletBalance}</dd></div>
        <div><dt>Available margin · {marginUnit}</dt><dd>{futures.availableMargin}</dd></div>
        <div><dt>Margin balance · {marginUnit}</dt><dd>{futures.marginBalance}</dd></div>
        <div><dt>Initial and maintenance margin</dt><dd>{futures.initialMargin} / {futures.maintenanceMargin}</dd></div>
        <div><dt>Open order initial margin</dt><dd>{futures.openOrderInitialMargin}</dd></div>
        <div><dt>Unrealized P&L</dt><dd><AccountPnl value={futures.unrealizedPnl} /></dd></div>
      </>}
    </dl>
    {!slim && snapshot && <>
      <AccountAssets key={snapshot.product} snapshot={snapshot} />
      {futures && <FuturesPositionRows snapshot={futures} />}
      {commission ? <details open><summary>Account commission{commission.symbol ? ` · ${commission.symbol}` : " · account defaults"}</summary>
        <div className="table-scroll"><table className="data-table"><thead><tr><th>Rate fraction</th><th>Maker</th><th>Taker</th><th>Buyer</th><th>Seller</th></tr></thead>
          <tbody>{([ ["Standard", commission.standard], ["Special", commission.special], ["Tax", commission.tax] ] as const)
            .filter(([, fee]) => fee !== null).map(([name, fee]) => <tr key={name}><td>{name}</td><td>{fee?.maker}</td><td>{fee?.taker}</td>
              <td>{fee?.buyer ?? "Unavailable"}</td><td>{fee?.seller ?? "Unavailable"}</td></tr>)}</tbody></table></div>
        {commission.discount && <p>{commission.discount.asset} discount fraction {commission.discount.rate} · Account {commission.discount.enabledForAccount ? "enabled" : "off"}
          {" · "}Symbol {commission.discount.enabledForSymbol ? "enabled" : "off"}</p>}
      </details> : product === "spot" ? <p>Account commission unavailable.{staleDetail}</p> : null}
      {futures && (bracket ? <details open><summary>Account leverage brackets · {bracket.symbol}</summary>
        {bracket.notionalCoefficient && <p>Binance account coefficient {bracket.notionalCoefficient}</p>}
        <div className="table-scroll"><table className="data-table"><thead><tr><th>Tier</th><th>Notional floor</th><th>Notional cap</th>
          <th>Maximum initial leverage</th><th>Maintenance rate fraction</th><th>Cumulative amount</th></tr></thead>
          <tbody>{bracket.tiers.map((tier) => <tr key={tier.bracket}><td>{tier.bracket}</td><td>{tier.floor}</td><td>{tier.cap}</td>
            <td>{tier.maxInitialLeverage}</td><td>{tier.maintenanceRatio}</td><td>{tier.cumulative}</td></tr>)}</tbody></table></div>
      </details> : <p>Account leverage brackets unavailable.{staleDetail}</p>)}
      {snapshot.notes.map((note) => <p key={note}>{note}</p>)}
    </>}
    {!slim && product === "usdm" && <>
      {!commission && <p>Account-specific commission unavailable.{staleDetail}</p>}
      {paperFee ? <p>Paper fee model · {paperFee.symbol} · {paperFee.kind === "account-verified" ? "Binance account rate" :
        paperFee.kind === "standard-estimate" ? "Binance standard estimate" : "Operator estimate"} · {paperFee.version}<br />
        Maker fraction {paperFee.maker} · Taker fraction {paperFee.taker} · USDT taker fees on entry and exit<br />
        Source {paperFee.source}</p> : <p>Paper fee model unavailable.</p>}
    </>}
  </SectionCard>;
}
