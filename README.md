# ArbiX-AI

**Intelligent Cross-Exchange Cryptocurrency Spot Arbitrage System**

ArbiX-AI is a modular, real-time cryptocurrency spot arbitrage research and paper-trading platform built with Node.js and TypeScript.

It monitors multiple cryptocurrency exchanges, analyzes live order books, evaluates cross-exchange price differences, and identifies potential arbitrage opportunities after considering trading fees, liquidity, market depth, and exchange trading rules.

The goal is to build a reliable, risk-aware arbitrage engine with a professional monitoring dashboard.

> **Current Status: Paper Trading Only**
>
> ArbiX-AI currently uses public market data and simulated execution. It does not place real exchange orders or move real funds. Live trading is not implemented.

## Project Goals

- Monitor multiple cryptocurrency exchanges in real time.
- Discover and map common trading pairs across exchanges.
- Analyze order books and executable market depth.
- Detect cross-exchange arbitrage opportunities.
- Evaluate potential profitability after fees and slippage.
- Simulate automated buy/sell execution.
- Track virtual balances, trades, and portfolio performance.
- Enforce configurable capital allocation and risk limits.
- Handle execution failures and shutdown safely.
- Provide a professional dashboard for monitoring the entire system.

## Supported Exchanges

| Exchange | Market Data |
| -------- | ----------- |
| Binance  | Spot        |
| Bybit    | Spot        |
| OKX      | Spot        |

The system uses public market data. Exchange-specific trading constraints are considered during market validation.

## Technology Stack

**Backend**

- Node.js
- TypeScript
- Fastify
- WebSocket

**Architecture & Tooling**

- Modular Monorepo
- pnpm Workspaces
- Shared market-data and execution services

**Frontend**

- React
- TypeScript
- Vite
- React Router

## Core Components

| Component            | Responsibility                                   |
| -------------------- | ------------------------------------------------ |
| Market Discovery     | Discovers available spot markets                 |
| Market Mapper        | Maps common trading pairs across exchanges       |
| Order Book Manager   | Maintains order-book data                        |
| Exchange Adapters    | Connects to public exchange market streams       |
| Arbitrage Scanner    | Evaluates cross-exchange opportunities           |
| Trading Rules        | Validates exchange-specific market constraints   |
| Virtual Wallet       | Manages simulated balances                       |
| Paper Trade Executor | Simulates paired buy/sell execution              |
| Risk Manager         | Enforces trading and portfolio risk rules        |
| API Server           | Exposes runtime information and engine endpoints |

## Current Implementation

The following core components have been implemented:

- Multi-exchange market discovery and mapping.
- Trading-pair validation.
- Binance, Bybit, and OKX public order-book integration.
- Multi-coin order-book management.
- Cross-exchange arbitrage scanning.
- Order-book-depth-based opportunity evaluation.
- Trading-rule validation.
- Virtual wallet and portfolio management.
- Automated paper buy/sell execution.
- Risk management.
- Trade cooldown.
- Daily trade limits.
- Duplicate trade protection.
- Paper execution reliability safeguards.
- Fastify API bootstrap and market-engine runtime.
- Scanner rejection diagnostics and trading-rule failure details.

Implementation and verification are ongoing. Not every component or edge case should be considered production-ready.

## API Endpoints

The local market-engine API currently exposes:

| Endpoint          | Description                    |
| ----------------- | ------------------------------ |
| `GET /health`     | Service health                 |
| `GET /status`     | Runtime status                 |
| `GET /markets`    | Selected mapped markets        |
| `GET /orderbooks` | Current order-book information |
| `GET /risk`       | Risk-management status         |
| `GET /portfolio`  | Virtual portfolio              |
| `GET /arbitrage`  | Arbitrage scan results         |

Default local API address:

`http://127.0.0.1:3001`

## Risk & Capital Protection

Capital protection is a central design requirement.

Planned controls include:

- Configurable global capital allocation limit.
- Configurable per-exchange allocation limits.
- Available wallet balance validation.
- Trade exposure limits.
- Daily loss limits.
- Daily trade limits.
- Cooldown and duplicate-trade protection.
- Safe handling of incomplete or failed paired executions.

The initial user-approved global capital ceiling is **$50**. Capital limits must remain user-configurable and must never be exceeded.

## Safe Bot Lifecycle

The system is being designed with explicit runtime states:

- STOPPED
- STARTING
- RUNNING
- STOPPING
- ERROR

A graceful stop must prevent new execution cycles while allowing active paired executions to finish and reconcile safely.

Incomplete executions and unresolved exposure must never be silently treated as successful.

## Architecture Principles

ArbiX-AI prioritizes:

1. Correctness over aggressive execution.
2. Realistic order-book and liquidity analysis.
3. Fee- and slippage-aware profitability evaluation.
4. Independent exchange wallet and inventory accounting.
5. Centralized capital and risk enforcement.
6. Reliable paired-execution handling.
7. Explicit runtime state management.
8. Modular, testable, maintainable TypeScript code.

Cross-exchange arbitrage requires sufficient pre-funded inventory on both exchanges. A purchase on one exchange does not automatically make that asset available for sale on another exchange.

## Development Roadmap

- [x] Market discovery
- [x] Multi-exchange market mapping
- [x] Trading-rule validation
- [x] Multi-coin order-book management
- [x] Arbitrage scanner
- [x] Virtual wallet
- [x] Automated paper execution
- [x] Risk-management integration
- [x] Cooldown and daily trade limits
- [x] Duplicate trade protection
- [x] Paper execution reliability
- [x] API bootstrap and runtime integration
- [ ] Complete market-data reliability improvements
- [ ] Improve trading-rule metadata coverage
- [ ] Configurable global and per-exchange capital controls
- [ ] Graceful shutdown and active-execution reconciliation
- [ ] Complete unit and integration test coverage
- [x] Dashboard foundation, responsive shell, and Overview
- [ ] Complete dashboard pages and monitoring workflows
- [ ] Final paper-trading validation and user review

## Future Scope

Exchange account integration is deliberately postponed.

Only after the paper-trading system, safety controls, and tests are complete and reviewed may read-only exchange account access be considered for balance and account-information retrieval.

Any future live-trading capability would require separate explicit approval and security review.

## Development Setup

Requirements:

- Node.js 24+
- pnpm 12+

Install dependencies:

```bash
pnpm install
```

Start the market-engine API in development mode:

```bash
pnpm --filter @arbix/market-engine dev:api
```

### API paper wallet baseline

Set `ARBIX_PAPER_WALLET_BASELINE` in the API process environment before the first
startup to seed simulated inventory. Each JSON array entry supplies an exchange
(`binance`, `bybit`, or `okx`), an asset symbol, and a nonnegative decimal string.
Asset symbols use 1 to 32 ASCII letters or digits. The API trims and uppercases
symbols and rejects duplicate exchange and asset combinations.

```powershell
$env:ARBIX_PAPER_WALLET_BASELINE = '[{"exchange":"binance","asset":"USDT","balance":"25"},{"exchange":"bybit","asset":"BTC","balance":"0.0002"},{"exchange":"okx","asset":"ETH","balance":"0.01"}]'
pnpm --filter @arbix/market-engine dev:api
```

- A pristine database stores the supplied baseline. An unset variable or `[]`
  establishes an empty baseline on first startup.
- On later startups, an unset variable uses the stored baseline. An explicit
  array must match it, including any zero-balance asset entries. Entry order,
  asset letter case, and equivalent decimal formatting can differ.
- Blank values, malformed JSON, added or removed assets, changed amounts,
  and invalid persisted records block engine startup. Inspect `/status` for the
  startup error. A populated database with no baseline requires operator review.
- The baseline supplies untouched balances. The SQLite wallet ledger supplies
  balances already changed by paper execution. Wallet balances are simulated
  inventory in asset units. Capital exposure remains subject to both the global
  ceiling and the per-exchange allocations. Cryptocurrency inventory is shown in
  native asset units with no estimated USD valuation.

Check service health:

```bash
Invoke-RestMethod http://127.0.0.1:3001/health
```

Start the dashboard (the API should be running separately):

```bash
pnpm dev:dashboard
```

Open `http://127.0.0.1:5173`. The dashboard development server is bound to
loopback and proxies `/api` requests to the local market-engine API. The
overview only displays values exposed by the API; portfolio valuation,
available free-wallet value, historical market prices, and per-exchange socket
connectivity are not currently provided by its endpoints.

Run market-engine tests:

```bash
pnpm --filter @arbix/market-engine test
```

Run TypeScript checks:

```bash
pnpm --filter @arbix/market-engine typecheck
```

## Project Philosophy

ArbiX-AI is not designed to chase every visible price difference.

It aims to identify opportunities that remain potentially profitable after accounting for execution costs, market depth, exchange constraints, and operational risks.

**The priority is building a dependable arbitrage system—not simply a fast one.**

---

**Project:** ArbiX-AI  
**Mode:** Paper Trading Only  
**Development:** In Progress
