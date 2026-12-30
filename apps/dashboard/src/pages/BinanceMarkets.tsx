import { FuturesCapital } from "./FuturesCapital";
import { useCallback, useEffect, useState } from "react";
import {
  BINANCE_CATALOGUE_PAGE_SIZE, BINANCE_CATALOGUE_SEARCH_LIMIT,
  type BinanceCataloguePage, type BinanceCatalogueQuery, type BinanceCatalogueReason,
} from "../../../../packages/shared-types/src/binance-catalogue";
import type { RegimeFrame } from "../../../../packages/shared-types/src/market-regime";
import { loadBinanceCataloguePage } from "../api";
import { ErrorState, LoadingState, SectionCard, StatusBadge } from "../components/ui";
import { MarketIntelligencePanel } from "./MarketIntelligencePanel";
import { RegimeSummary, useMarketEvidenceClock } from "./MarketRegimePanel";
import { display, marketSourceLabel } from "./terminal-format";
import { OperatorTimestamp } from "../components/operator-time";

const initialQuery: BinanceCatalogueQuery = { search: "", product: "all", eligibility: "all", page: 1 };
const productLabel = { spot: "Spot", usdm: "USDⓈ-M Futures" } as const;
const sourceLabel = { fixture: "DEMO DATA", cached: "CACHED DATA", unavailable: "UNAVAILABLE" } as const;
const reasons: Record<BinanceCatalogueReason, string> = {
  "duplicate-instrument": "Conflicting instrument records",
  "stale-rules": "Rule snapshot expired or has an invalid observation time",
  "trading-status-unavailable": "Trading status unavailable",
  "not-trading": "Market is not trading",
  "spot-permission-unavailable": "Spot permission unavailable",
  "spot-disabled": "Spot trading disabled",
  "futures-contract-rules-unavailable": "Futures contract type or margin asset unavailable",
  "market-order-unavailable": "Market order support unavailable",
  "price-filter-unavailable": "Price filter missing or invalid",
  "quantity-filter-unavailable": "Quantity filter missing or invalid",
  "market-lot-filter-unavailable": "Market-order lot filter missing or invalid",
  "minimum-notional-unavailable": "Applicable market-order notional rules missing or invalid",
  "invalid-rule-bounds": "Rule limits conflict",
  "fee-unavailable": "Taker fee evidence missing or invalid",
  "liquidity-unavailable": "Liquidity sample or threshold unavailable",
  "stale-liquidity": "Liquidity sample expired or has an invalid observation time",
  "insufficient-liquidity": "Sampled depth below threshold",
  "resource-budget-unavailable": "Resource assessment unavailable",
  "resource-budget-denied": "Outside resource budget",
};

export function BinanceMarkets({ catalogueRevision = 0 }: { catalogueRevision?: number }) {
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState(initialQuery);
  const [refreshQuery, setRefreshQuery] = useState<BinanceCatalogueQuery>();
  const [selectedId, setSelectedId] = useState<string>();
  const [result, setResult] = useState<{ query: BinanceCatalogueQuery; data?: BinanceCataloguePage; error?: string }>();
  const updateRegime = useCallback((regime: RegimeFrame) => {
    setResult((previous) => {
      if (!previous?.data) return previous;
      const rows = previous.data.rows.map((row) => row.id === regime.id ? { ...row, regime } : row);
      return { ...previous, data: { ...previous.data, rows } };
    });
  }, []);
  useEffect(() => {
    const request = new AbortController();
    let active = true;
    loadBinanceCataloguePage(query, AbortSignal.any([request.signal, AbortSignal.timeout(10_000)]), refreshQuery === query).then(
      (data) => { if (active) setResult({ query, data }); },
      (error: unknown) => { if (active) setResult({ query, error: error instanceof Error ? error.message : "Request failed." }); },
    );
    return () => { active = false; request.abort(); };
  }, [query, refreshQuery, catalogueRevision]);
  const data = result?.query === query ? result.data : undefined;
  const error = result?.query === query ? result.error : undefined;
  const regimeNow = useMarketEvidenceClock(data?.rows.flatMap((row) => [row.regime, { expiresAt: row.capital?.expiresAt ?? null }]) ?? []);
  const setFilter = (filter: Partial<BinanceCatalogueQuery>) => setQuery((previous) => ({ ...previous, ...filter, page: 1 }));
  const lastPage = Math.max(1, Math.ceil((data?.total ?? 0) / BINANCE_CATALOGUE_PAGE_SIZE));
  const selected = data?.rows.find(({ id }) => id === selectedId);
  return <><SectionCard title="Instrument eligibility" subtitle="Read-only screening for Spot and USDⓈ-M Futures. Eligibility grants no execution permission."
    action={data && <StatusBadge tone="warning">{sourceLabel[data.source]}</StatusBadge>}>
    <form className="terminal-catalogue-filters" onSubmit={(event) => {
      event.preventDefault();
      setFilter({ search: search.trim() });
    }}>
      <label>Symbol or asset <input value={search} maxLength={BINANCE_CATALOGUE_SEARCH_LIMIT}
        onChange={(event) => setSearch(event.target.value)} placeholder="e.g. SOL or USDC" /></label>
      <button className="refresh-button" type="submit">Search</button>
      <label>Product <select value={query.product}
        onChange={(event) => setFilter({ product: event.target.value as BinanceCatalogueQuery["product"] })}>
        <option value="all">All products</option><option value="spot">Spot</option><option value="usdm">USDⓈ-M Futures</option>
      </select></label>
      <label>Eligibility <select value={query.eligibility}
        onChange={(event) => setFilter({ eligibility: event.target.value as BinanceCatalogueQuery["eligibility"] })}>
        <option value="all">All results</option><option value="eligible">Eligible</option><option value="rejected">Rejected</option>
      </select></label>
      <button className="refresh-button" type="button" onClick={() => {
        const next = { ...query };
        setRefreshQuery(next);
        setQuery(next);
      }}>Refresh market overview</button>
    </form>
    {error && <ErrorState title="Catalogue unavailable" message={error} />}
    {!data && !error && <LoadingState label="Loading instruments" />}
    {data && <div>
      <div className="terminal-chart-key">{(["spot", "usdm"] as const).map((product) => <span key={product}>
        {productLabel[product]} {data.observedAt[product] === null ? "snapshot unavailable" : <OperatorTimestamp at={data.observedAt[product]} />}
      </span>)}</div>
      {data.ignoredRows > 0 && <p>{data.ignoredRows} duplicate or malformed rows omitted.</p>}
      {data.source === "unavailable" ? <p>No offline exchange-information snapshot is available.</p>
        : !data.rows.length ? <p>No matching instruments on this page.</p>
        : <div className="table-scroll"><table className="data-table terminal-catalogue-table">
          <thead><tr><th>Instrument</th><th>Price</th><th>24h change</th><th>24h quote volume</th><th>Spread · bps</th>
            <th>Regime</th><th>Trading status</th><th>Price tick</th><th>Quantity step</th>
            <th>Market minimum</th><th>Fee evidence</th><th>Eligibility</th></tr></thead>
          <tbody>{data.rows.map(({ id, product, symbol, baseAsset, quoteAsset, tradingStatus, contractType, marginAsset, orderTypes,
            rules, fee, market, regime, capital, reasons: rejection }) => <tr key={id}>
            <td><button type="button" className="terminal-instrument" onClick={() => setSelectedId(id)} aria-pressed={id === selectedId}
              aria-label={`${symbol} ${productLabel[product]} market details`}><strong>{symbol}</strong></button>
              <small>{productLabel[product]} · {baseAsset}/{quoteAsset}</small>
              <details><summary>Trading rules</summary>
                <dl>
                  {contractType && <div><dt>Contract</dt><dd>{contractType}</dd></div>}
                  {marginAsset && <div><dt>Margin asset</dt><dd>{marginAsset}</dd></div>}
                  <div><dt>Order types</dt><dd>{orderTypes.join(", ") || "Unavailable"}</dd></div>
                  <div><dt>Price bounds</dt><dd>{rules.minPrice ?? "—"} – {rules.maxPrice ?? "—"}</dd></div>
                  <div><dt>Lot bounds</dt><dd>{rules.minQuantity ?? "—"} – {rules.maxQuantity ?? "—"}</dd></div>
                  <div><dt>Additional market lot</dt><dd>{rules.marketMinQuantity ?? "—"} – {rules.marketMaxQuantity ?? "—"}
                    {rules.marketQuantityStep && ` in ${rules.marketQuantityStep} steps`}</dd></div>
                  <div><dt>Market notional ceiling</dt><dd>{rules.marketMaxNotional ?? "—"}</dd></div>
                </dl>
              </details>
            </td>
            <td>{display(market?.price)}{market && <small>{marketSourceLabel[market.source]} · {market.freshness}</small>}</td>
            <td>{market ? `${display(market.change24hPercent)}%` : "Unavailable"}</td>
            <td>{market ? `${display(market.volume24hQuote)} ${quoteAsset}` : "Unavailable"}</td>
            <td>{display(market?.spreadBps)}</td>
            <td><RegimeSummary frame={regime} now={regimeNow} /></td>
            <td>{tradingStatus ?? "Unavailable"}</td><td>{rules.priceTick ?? "Unavailable"}</td>
            <td>{rules.quantityStep ?? "Unavailable"}</td>
            <td>{rules.marketMinNotional ? `${rules.marketMinNotional} ${quoteAsset}` : "Unavailable"}</td>
            <td>{fee ? <><span>{fee.source}</span><small>Buy {fee.buyTaker} / Sell {fee.sellTaker} taker rate</small></> : "Unavailable"}</td>
            <td><StatusBadge tone={rejection.length ? "warning" : "positive"}>{rejection.length ? "Rejected" : "Eligible"}</StatusBadge>
              {!!rejection.length && <ul>{rejection.map((reason) => <li key={reason}>{reasons[reason]}</li>)}</ul>}
              {product === "usdm" && <FuturesCapital screen={capital} now={regimeNow} />}
            </td>
          </tr>)}</tbody>
        </table></div>}
    </div>}
    <div className="terminal-pagination">
      <span>{data ? `${data.total} matches · Page ${data.page} of ${lastPage}` : ""}</span>
      <button type="button" className="refresh-button" disabled={!data || query.page <= 1}
        onClick={() => setQuery({ ...query, page: query.page - 1 })}>Previous</button>
      <button type="button" className="refresh-button" disabled={!data || query.page >= lastPage}
        onClick={() => setQuery({ ...query, page: query.page + 1 })}>Next</button>
    </div>
  </SectionCard>{selected && <MarketIntelligencePanel key={selected.id} instrument={selected} onRegime={updateRegime} />}</>;
}
