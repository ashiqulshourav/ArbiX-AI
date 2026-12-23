> **Historical record.** This document is outside the active Binance-only product. Use its recorded checkpoint for evidence and isolated rollback review. [Archive index](README.md)

# Architecture (initial)

- `apps/market-engine`: public market data ingestion and in-memory processing.
- `packages/shared-types`: exchange-neutral market data contracts.
- `packages/exchange-interface`: adapter contract shared by exchange integrations.

## Data flow
Exchange public WebSocket -> adapter -> normalized, validated order-book event -> in-memory market state -> opportunity scanner -> paper simulator.

The dashboard and persistence layers must not block the market-data hot path. Order-book snapshot/delta synchronization must be implemented per exchange before a book is marked valid.
