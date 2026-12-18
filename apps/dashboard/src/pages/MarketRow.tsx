import { useEffect, useRef, useState } from "react";
import type { RefObject } from "react";
import type {
  MarketExchangeId,
  MarketSummary,
  OrderBookSummary,
  SpotMarketMetadata,
} from "../api";
import { StatusBadge } from "../components/ui";
import {
  EXCHANGE_IDS,
  getOrderBookCoverage,
} from "./market-utils";

const EXCHANGE_LABELS: Record<MarketExchangeId, string> = {
  binance: "Binance",
  bybit: "Bybit",
  okx: "OKX",
  gate: "Gate.io",
};

const RULE_FIELDS: Array<{ key: keyof SpotMarketMetadata; label: string }> = [
  { key: "priceTickSize", label: "Price tick size" },
  { key: "minPrice", label: "Minimum price" },
  { key: "maxPrice", label: "Maximum price" },
  { key: "quantityStepSize", label: "Quantity step size" },
  { key: "marketQuantityStepSize", label: "Market quantity step size" },
  { key: "minQuantity", label: "Minimum quantity" },
  { key: "maxQuantity", label: "Maximum quantity" },
  { key: "marketMinQuantity", label: "Market minimum quantity" },
  { key: "marketMaxQuantity", label: "Market maximum quantity" },
  { key: "minNotional", label: "Minimum notional" },
  { key: "maxNotional", label: "Maximum notional" },
];

function formatAge(ageMs: number | null): string {
  if (ageMs === null) return "Not reported";
  if (Math.abs(ageMs) < 1000) return `${ageMs} ms`;
  return `${(ageMs / 1000).toFixed(1)} s`;
}

function MarketDetailsPanel({
  market,
  orderBooks,
  orderBookStatusUnavailable,
  panelRef,
}: {
  market: MarketSummary;
  orderBooks: readonly OrderBookSummary[] | null;
  orderBookStatusUnavailable: boolean;
  panelRef: RefObject<HTMLDivElement>;
}) {
  const exchanges = EXCHANGE_IDS.filter(
    (exchange) => market.exchanges[exchange] !== undefined,
  );

  return (
    <div ref={panelRef} className="market-details" style={{ maxWidth: "calc(100vw - 88px)" }}>
      <div className="market-details__heading">
        <div>
          <h3>{market.symbol} market details</h3>
          <p>Exchange rule metadata is shown as reported by the selected-market API.</p>
        </div>
        <p className="market-details__disclaimer">
          Market metadata and order-book validity do not indicate connectivity or executability.
        </p>
      </div>
      <div className="market-details__grid">
        {exchanges.map((exchange) => {
          const metadata = market.exchanges[exchange];
          if (!metadata) return null;
          const missingRuleFields = RULE_FIELDS.filter(
            ({ key }) => metadata[key] === undefined,
          );
          const orderBook = orderBooks?.find(
            (book) => book.exchange === exchange && book.symbol === market.symbol,
          );

          return (
            <section className="market-details__exchange" key={exchange}>
              <div className="market-details__exchange-header">
                <h4>{EXCHANGE_LABELS[exchange]}</h4>
                <StatusBadge tone="teal">Market metadata available</StatusBadge>
              </div>
              {missingRuleFields.length > 0 ? (
                <div className="market-details__metadata-status">
                  <StatusBadge tone="warning">Metadata incomplete</StatusBadge>
                  <span>
                    {missingRuleFields.length} optional rule field
                    {missingRuleFields.length === 1 ? " is" : "s are"} not reported.
                  </span>
                </div>
              ) : null}
              <dl className="market-details__fields">
                <div>
                  <dt>Exchange symbol</dt>
                  <dd>{metadata.exchangeSymbol}</dd>
                </div>
                {RULE_FIELDS.map(({ key, label }) => (
                  <div key={key}>
                    <dt>{label}</dt>
                    <dd>{metadata[key] ?? "Not reported"}</dd>
                  </div>
                ))}
              </dl>
              <div className="market-details__book">
                <strong>Order-book status</strong>
                {orderBookStatusUnavailable ? (
                  <StatusBadge tone="neutral">Order-book status unavailable</StatusBadge>
                ) : orderBook?.valid ? (
                  <StatusBadge tone="positive">Order book valid</StatusBadge>
                ) : orderBook ? (
                  <StatusBadge tone="negative">Order book invalid</StatusBadge>
                ) : (
                  <StatusBadge tone="warning">Order book unavailable</StatusBadge>
                )}
                {orderBookStatusUnavailable ? (
                  <span>Order-book status could not be loaded.</span>
                ) : orderBook ? (
                  <span>Reported age: {formatAge(orderBook.ageMs)}</span>
                ) : (
                  <span>No order-book status was reported for this exchange and market.</span>
                )}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}

export function MarketRow({
  market,
  orderBooks,
  orderBookStatusUnavailable,
  displayedVenues = EXCHANGE_IDS.filter((exchange) => exchange !== "gate" || market.exchanges.gate),
}: {
  market: MarketSummary;
  orderBooks: readonly OrderBookSummary[] | null;
  orderBookStatusUnavailable: boolean;
  displayedVenues?: readonly MarketExchangeId[];
}) {
  const [expanded, setExpanded] = useState(false);
  const detailsPanelRef = useRef<HTMLDivElement>(null);
  const detailsId = `market-details-${market.symbol.replace(/[^a-zA-Z0-9_-]/g, "-")}`;
  const coverage = orderBooks === null
    ? null
    : getOrderBookCoverage(market, orderBooks);

  useEffect(() => {
    if (expanded && window.innerWidth <= 760) {
      detailsPanelRef.current?.scrollIntoView({ block: "nearest", inline: "start" });
    }
  }, [expanded]);

  return (
    <>
      <tr>
        <td data-label="Market / symbol">
          <strong className="market-table__symbol">{market.symbol}</strong>
        </td>
        <td data-label="Base asset">{market.baseAsset}</td>
        <td data-label="Quote asset">{market.quoteAsset}</td>
        {displayedVenues.map((exchange) => {
          const listed = market.exchanges[exchange] !== undefined;
          return (
            <td data-label={`${EXCHANGE_LABELS[exchange]} availability`} key={exchange}>
              <StatusBadge
                tone={listed ? "teal" : "neutral"}
                title={
                  listed
                    ? `Market metadata is available on ${EXCHANGE_LABELS[exchange]}; this does not indicate connectivity.`
                    : `No selected-market metadata is available on ${EXCHANGE_LABELS[exchange]}.`
                }
              >
                {listed ? "Metadata available" : "Not selected"}
              </StatusBadge>
            </td>
          );
        })}
        <td data-label="Valid order-book coverage">
          {coverage ? (
            <div className="market-table__coverage">
              <strong>{coverage.valid} valid</strong>
              <span>{coverage.reported} of {coverage.total} reported</span>
            </div>
          ) : (
            <StatusBadge tone="neutral">Unavailable</StatusBadge>
          )}
        </td>
        <td data-label="Market details">
          <button
            type="button"
            className="market-details-toggle"
            aria-expanded={expanded}
            aria-controls={detailsId}
            onClick={() => setExpanded((current) => !current)}
          >
            {expanded ? "Hide details" : "View details"}
          </button>
        </td>
      </tr>
      <tr id={detailsId} hidden={!expanded} className="market-details-row">
        <td colSpan={5 + displayedVenues.length}>
          <MarketDetailsPanel
            market={market}
            orderBooks={orderBooks}
            orderBookStatusUnavailable={orderBookStatusUnavailable}
            panelRef={detailsPanelRef}
          />
        </td>
      </tr>
    </>
  );
}
