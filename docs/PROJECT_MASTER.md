# ArbiX-AI project master

## Autonomous trading product vision (approved direction, not implemented)

The target product is a **fully autonomous, Binance-only Spot and USDⓈ-M Futures trading system**. After the operator explicitly configures trading budgets and risk policy, the eventual system should continuously monitor eligible markets, assess timestamped technical/SMC/volume/order-book/regime evidence, select only validated strategies, decide whether to trade or abstain, size and manage positions, execute entries/exits, reconcile orders and balances, and report performance. Routine trade selection is not intended to require manual confirmation after separately approved automation is enabled. This is a **future product requirement**, not permission to place live orders now.

**Operator-owned capital allocation.** Model total account assets separately from (1) Spot trading budget, (2) Futures collateral/risk budget, and (3) protected/unallocated funds. For example, an account showing $100 may be configured with $50 Spot, $20–$30 Futures, and the remainder protected. These are illustrative future settings, **not current supported limits or a change to the existing USD 50 paper hard cap**. Both trading budgets together must fit verified available funds, with conservative valuation, reserved funds, fees and existing liabilities included. Unallocated funds must never be used as trading collateral, transferred, or implicitly reassigned. Futures leverage does not expand the operator's approved loss/exposure policy; margin, notional exposure, stressed loss, liquidation and funding require separate bounds.

Only the operator may approve increases, reductions or reallocations. Changes must be authenticated, durable, audited and checked against outstanding orders, positions, reservations and collateral before taking effect. A reduction that cannot safely be applied immediately must be rejected or held pending explicit safe reconciliation. Profit must not automatically increase approved trading budgets. **Whether realized profits can ever be reinvested automatically remains an open operator decision**; until resolved, fail closed and require explicit operator approval for any budget increase.

**Independent control boundary.** AI or strategy output is advisory to a deterministic, fail-closed risk/admission engine. Missing or stale data, invalid trading rules, unvalidated strategy versions, excessive loss or exposure, unavailable protection orders, inconsistent accounting, and recovery uncertainty block new entries. Emergency Stop must block entries and preserve/reconcile open exposure safely. Automated Spot and Futures execution, private exchange access, live orders, credentials, transfers and any higher capital ceiling remain separately gated by implementation, testing, supervised paper acceptance, explicit operator approval and applicable compliance review. No profitability guarantee is implied.


## Product and operating model

ArbiX-AI is a **Binance-only Spot and USDⓈ-M Futures trading ecosystem** under development. The operator uses one local dashboard and API on `127.0.0.1:5173` for research, supervised paper trading and portfolio oversight. The launcher supports a read-only fixture profile and separately enabled Binance Spot and isolated Futures paper profiles. Explicit Start, default-off automation, durable reconciliation and the combined USD 50 paper hard cap apply. [Futures paper procedure](FUTURES_PAPER_RUNBOOK.md) · [Safety invariants](SAFETY_INVARIANTS.md)

## Product requirements and current status

| Area | Product requirement | Current evidence |
| --- | --- | --- |
| Markets | Discover all eligible Binance Spot and USDⓈ-M Futures instruments. Admit or subscribe according to instrument status, trading rules, liquidity, fees, data quality, capital and measured resource limits. Catalogue breadth and active subscription capacity are separate. | Markets accepts complete saved exchange-information lists and keeps products separate. Phase 3 adds optional product-wide public ticker batches and on-demand detail for native catalogue IDs. Public acquisition and actual coverage remain unverified. Spot paper still enrolls up to two configured Binance USDT instruments. |
| Analysis | Combine technical indicators, candlestick patterns, Smart Money Concepts (SMC), market structure, volume, volatility, order books, market regimes, crypto news and relevant public social statements. Treat external inputs as timestamped, attributed evidence. Signals require validation. | Phases 4–6C have offline-verified technical and SMC projections. Task 2 joins confirmed indicators, SMC, regimes, depth and reviewed news for strategy decisions. Markets shows zone lifecycle and optional same-product context. Broader candle patterns, real publisher availability and market coverage remain unverified. |
| Strategies | Maintain a modular, versioned multi-strategy registry. Use reproducible backtests, walk-forward out-of-sample validation and live paper evaluation. Select strategies by evidence, including realistic fees, filling assumptions and costs. | Six versioned rule families, independent held-out replay and operator-controlled resumable shadow capture are implemented. The dashboard shadow controls have fixture evidence. Runtime entry remains opt-in via reviewed instrument-specific evidence and existing paper gates. Supervised dashboard shadow use and validated paper performance are pending. [Research workspace](RESEARCH_WORKSPACE.md) |
| Futures | Support LONG and SHORT, adaptive NORMAL, MEDIUM and HIGH leverage, margin, funding, liquidation protection and a mandatory durable stop-loss. Choose the lowest eligible leverage. HIGH requires explicit approval and stays subject to hard portfolio loss limits. | Task 1 integrates the policy with isolated paper admission, partial IOC fills, funding receipts, mark-triggered SL/TP, liquidation and reduce-only recovery. Mocked tests verify supervised paper mechanics. Binance market and bracket parity remain pending. |
| Portfolio | Track independent Spot and Futures balances, positions and P&L. Show combined exposure and enforce shared aggregate risk alongside product, strategy and correlation limits. Position capacity follows risk, liquidity and host resources. | Task 1 adds shared gross and fully correlated exposure gates, isolated capital reservations, durable observed equity peaks and a maximum-loss allowance. The merged journal is paginated and virtualized. Public-market acceptance remains pending. |
| Sessions and execution | Operator-controlled Start and drain, bounded screening and admission, durable reconciliation, and separately authorized native exchange execution. | Unified paper sessions and catalogue reload have offline evidence. Mock Binance contracts cover signing, account and fill quantities, native protection and explicit repair. Production credential resolution, private event recovery, exchange acceptance and authorization remain pending. [Session runbook](TRADING_SESSION_RUNBOOK.md) |
| Interface | Provide Home, Markets, Spot, Futures, Positions, Strategies, News, Backtesting, Performance, Risk Management and Settings in a unified dark and light terminal. Show data freshness, provenance and missing values. | Home displays recorded equity, signed P&L, UTC activity, positions and conditional-intent decisions. Futures exposes operator controls and accounting, and Markets and Risk show available paper evidence. Demo figures stay outside persisted trading statistics. |
| Deployment | Keep separate Development and Production folders. Deploy versioned releases with independent state, verified backups and tested rollback. | Standalone Windows release candidate verified in a separate folder and exercised in Chromium read-only mode. Populated backup, restore and rollback acceptance and deployment approval remain pending. [Production procedure](PRODUCTION_RELEASE_RUNBOOK.md) |

## Evidence boundaries

- **Implemented** means the behavior exists in the current source.
- **Offline-verified** means the recorded fixtures or local checks passed for the named behavior and revision. A green suite is separate from an independent acceptance decision.
- **Real-market-verified** requires scoped and reproducible Binance public-market evidence from the current feature, with observed results and relevant limits. Simulated fills remain paper fills. This work records no new real-market Binance terminal evidence.
- **Planned** means the deliverable or its active integration is pending.

The separately authorized Development BTC breakout v1 pilot collects guarded Spot paper evidence on an isolated 20 USDT ledger. Its individual cases are eligible for independent inspection. The approved strategy thresholds, approved ledger and live gate stay separate. [Research operator procedure](TRADING_SESSION_RUNBOOK.md#supervised-btc-guarded-paper-research)

The earlier cross-exchange product is retired from the terminal. Historical ACC-01, OPS-01, PAPER-03 and OPS-02 verdicts retain their original scope, dates and results. PAPER-03 execution and extended OPS-02 acceptance were unresolved in that scope. Both are superseded as Binance-only product gates. Keep archived source checkpoints, ledgers, recovery procedures and acceptance receipts available. [Archived operator reference](LEGACY_ARBITRAGE_REFERENCE.md) · [Testing and acceptance](TESTING_AND_ACCEPTANCE.md)

## Documentation ownership

| Document | Use it for |
| --- | --- |
| [Current handoff](CURRENT_HANDOFF.md) | Current checkpoint, verification status and exact next task |
| [Architecture](architecture.md) | Implemented platform, target data flow, accounting and release separation |
| [Roadmap](DEVELOPMENT_ROADMAP.md) | Delivery sequence with scoped acceptance gates |
| [Feature registry](FEATURE_REGISTRY.md) | Implementation and evidence status |
| [Safety invariants](SAFETY_INVARIANTS.md) | Product safeguards, planned admission boundaries and archived invariants |
| [Testing and acceptance](TESTING_AND_ACCEPTANCE.md) | Reproduction commands and historical and current evidence |
| [Development log](DEVELOPMENT_LOG.md) | Append-only implementation and verification record |
| [Spot fee configuration](SPOT_FEE_CONFIGURATION.md) | Fee provenance, launch configuration and paper assumptions |
| [Repository instructions](../AGENTS.md) | Change, verification and publication rules |
