# ArbiX-AI project master

## Identity and purpose

ArbiX-AI is a local research and paper-trading platform for cross-exchange cryptocurrency spot arbitrage. It uses public market data to estimate whether a buy on one venue and a sell on another remain economically interesting after order-book depth, taker fees, trading constraints, and operational risk are considered. It also provides a simulator and durable accounting for studying execution failures, incomplete fills, and restarts. Profitability depends on market conditions and execution assumptions. Paper results are estimates.

The original problem described in the project materials is that a visible price difference alone cannot establish a viable cross-exchange trade. The two books can age or diverge, available depth can disappear, fees can consume the spread, and the sell venue needs inventory before the cycle begins. The code and Git history suggest a staged design that starts with public data, models execution and exposure, and establishes durable paper safety before considering private exchange access. [README](../README.md) · [Initial architecture note](architecture-initial.md)

## Objectives and operating model

The business objectives are to screen out uneconomic candidates early, make exposure and failure costs visible to the operator, and collect evidence for deciding whether to advance beyond simulation. The repository establishes no revenue target or expectation of profitability.

| Horizon | Objective | Evidence |
| --- | --- | --- |
| Short term | Establish repeatable paper safety acceptance, preserve capital and accounting during restarts, and let operators explain why a scan or execution was blocked. | Current engineering objective |
| Medium term | Run extended paper exercises with the accepted lifecycle controls, improve operational visibility, and manage exchange metadata freshness. | Proposed roadmap |
| Long term | Consider separately approved read-only account access, reconciliation, and eventually tightly controlled live execution. Evaluate more venues, performance, and AI assistance after the corresponding gates. | Proposed and approval-gated |

The current operating model serves a local operator or researcher and the developers testing the engine. A Fastify API starts public spot adapters and shares diagnostics with a local React dashboard. The API scans on request and offers paper lifecycle and capital controls. A separate, default-disabled PAPER-01 coordinator consumes changed public books during operator-started sessions and calls the in-process guarded paper executor. Submission and recovery stay inside the runtime. [Architecture](architecture.md) · [Runtime](../apps/market-engine/src/runtime/market-engine-runtime.ts) · [API routes](../apps/market-engine/src/api/app.ts)

## Strategy and workflow

1. Discover active public spot instruments from Binance, Bybit, and OKX. Map native symbols to common base and quote pairs. The runtime selects allowlisted base assets with a `USDT` quote on at least two venues.
2. Synchronize per-exchange books from public WebSockets and venue-specific snapshot handling. The scanner evaluates both directions for each available venue pair at a configured quantity.
3. Estimate buy cost from asks and sell proceeds from bids with VWAP. Apply estimated taker fees, check depth and market-order rules, and return positive estimated results and rejection diagnostics.
4. When the paper executor is called, it validates book snapshots and inputs, checks risk and capital, and models independent fills and wallet movements. The runtime supplies the tracker, wallet, risk manager, capital manager, and available persistence.
5. Persist paper outcomes and risk events in SQLite. Incomplete or unknown outcomes keep their capital reserved and require reconciliation. Confirmed outcomes settle through the durable execution path. Dashboard pages present API-reported data.

The runtime's default base selection is BTC, ETH, BNB, SOL, XRP, ADA, DOGE, TRX, LINK, LTC, AVAX, DOT, BCH, UNI, and TON. Scanner quantities are defined separately. LINK and TON are in the default base selection and currently have no default scan quantity. Actual selected markets depend on discovery, provider availability, and valid metadata. Fees reflect estimated public baselines in code. [Discovery](../apps/market-engine/src/market/market-discovery.ts) · [Runtime defaults](../apps/market-engine/src/runtime/market-engine-runtime.ts) · [Scanner](../apps/market-engine/src/arbitrage/arbitrage-scanner.ts) · [Fees](../apps/market-engine/src/config/trading-fees.ts)

## Checkpoint and evidence

| Item | State |
| --- | --- |
| Phase 6.7 implementation checkpoint | `455c6d1` · Persist capital allocation settings · 2026-12-17 |
| ACC-01 acceptance | `7074698` · Harden durable capital and execution safety. See the audit matrix for all eleven dispositions. |
| OPS-01 acceptance | Completed on 2026-12-17 in the working tree based on `7074698`. Paper emergency latching, timeout escalation, safe reset and restart are verified. |
| Latest automated results | 542 engine and 69 dashboard tests passed in the MKT-02 worktree based on `34401c0`. Workspace typecheck and production build passed. [Acceptance evidence](TESTING_AND_ACCEPTANCE.md#mkt-02-gateio-public-spot-acceptance) |
| OPS-02 gate | Automated acceptance, short public validation and Windows writer recovery completed. The latest live 30-minute BTC run passed all ten dashboard checkpoints and failed the RSS gate. The observer proxy fix passed offline. The longer stages remain gated on a 30-minute run that passes the runner and dashboard gates together. [Latest review](TESTING_AND_ACCEPTANCE.md#ops-02-observer-rss-follow-up) |

Use **source-confirmed** for statements inspected in code, **reported** for past test results, **inferred** for design intent drawn from repository evidence, and **proposed** for unimplemented work. The registry tracks implementation and verification independently. A green suite and an independent acceptance verdict are separate records. [Registry](FEATURE_REGISTRY.md) · [Testing and acceptance](TESTING_AND_ACCEPTANCE.md) · [Development log](DEVELOPMENT_LOG.md)

## Implemented capabilities and remaining work

- The Binance-only trading terminal has a read-only Phase 1 fixture foundation with product-scoped Spot and USDⓈ-M Futures instruments, separate account views, one bounded update channel, and a virtualized positions page. Its separate leverage policy evaluator is offline. The legacy arbitrage workflow and acceptance record remain available. [Architecture](ARCHITECTURE.md#binance-trading-terminal-foundation) · [Phase 1 verification](TESTING_AND_ACCEPTANCE.md#phase-1-read-only-trading-terminal)

- Public spot discovery, market normalization, sequence-aware book clients, rule validation, executable-depth scanning, and reasons for rejected opportunities.
- Opt-in Gate.io public spot discovery, books and scanner diagnostics.
- Paper wallet and paired-execution service with estimated fee handling, reservations, risk limits, zero-fill handling, and simulated recovery.
- SQLite wallet baselines, exact per-asset restoration, execution and accounting records, durable capital settings, and explicit offline legacy baseline onboarding.
- Loopback API and eight dashboard views, with paper Start, graceful Stop, emergency latch and separate safe reset. The read-only Paper Execution Monitor projects bounded telemetry from the existing engine and ledger. [Operator guide](../README.md#paper-execution-monitor)
- A Windows on-demand launcher serves the built dashboard with the loopback API. The operator starts the engine explicitly, and leaving the local session drains admitted work before closing SQLite. A checkout lock excludes other interactive engine sessions. [Operator workflow](../README.md#on-demand-local-operation-on-windows)
- The operator starts and stops when the PC and internet are available. The interactive Scanner page displays bounded hourly history and recent reports with measured RUNNING and sampled time, fresh-scan coverage, and separate settled paper P&L. The fixed-window PROF-02 study is optional. [Session research](../README.md#session-profitability-research)
- PAPER-01 requires a file-backed ledger and explicit launch opt-in. PAPER-02 independently verified bounded Windows operation with controlled book frames, including durable settlement and retained exposure after interruption. Public-feed admission, profitability and sustained resource acceptance remain open. [PAPER-02 verification](TESTING_AND_ACCEPTANCE.md#paper-02-independent-windows-operating-acceptance)
- PAPER-03 runs one selected Binance and Bybit pair per isolated session, with BTC/USDT as the default and ETH/USDT available by explicit selection. It retains one guarded submission and a 90-second Stop deadline after explicit Start. The immutable pair and venue scope applies to discovery, both directions of selection and bounded monitoring. The second BTC trial and first ETH trial verified the deadline, paired freshness samples and a clean automation-off reopen with no qualifying candidates. The ETH run also verified funded sizing against current venue rules. Market-driven admission and settlement remain unverified. [PAPER-03 ETH verification](TESTING_AND_ACCEPTANCE.md#paper-03-supervised-ethusdt-public-trial) · [Phase 2 offline verification](TESTING_AND_ACCEPTANCE.md#multi-exchange-phase-2-scoped-paper-session)
- An offline profitability screen and a bounded Binance/Bybit BTC/USDT runner that can submit fresh candidates to the guarded paper executor. The first rule-valid public capture produced zero opportunities after fees. Optional public-market enrollment limits and page-scoped dashboard polling support lightweight operation. Market-driven filled profitability and resource acceptance remain pending. [Usage](../README.md#validate-btcusdt-with-a-short-paper-capture) · [Verification](TESTING_AND_ACCEPTANCE.md#bounded-btcusdt-paper-validation)
- `ACC-01` verified capital and persistence integration. `OPS-01` verified admission during shutdown, timeout escalation and preservation of unresolved exposure through restart. The OPS-02 harness covers deterministic operations and file-backed process interruption. Extended public validation is the remaining gate. [Current handoff](CURRENT_HANDOFF.md) · [Safety invariants](SAFETY_INVARIANTS.md)

Known limitations include estimated fees, feed enrollment at explicit Start, a fixed default per-symbol scan size, and in-process paper execution and recovery. Market rules for enrolled instruments refresh during running sessions and expire per venue. Wallet totals represent asset units. Extended public-feed validation, private account integration, inventory reconciliation, additional venues, monitoring, deployment, and AI-assisted optimization remain future work. [Architecture](architecture.md) · [Roadmap](DEVELOPMENT_ROADMAP.md)

## Financial boundaries

The hard maximum for total paper exposure is **USD 50**, with a lower protected startup ceiling allowed. The capital manager must enforce the active global and venue limits, available balances, and both legs of every paired reservation. The wallets are independent and the sell-side inventory must already be present at the sell venue. Wallet baselines and allocation settings are separate. The normal persistent paths commit capital configuration and wallet batches before updating their in-memory values, and commit terminal settlement before releasing the corresponding in-memory reservation. Incomplete hydration blocks execution mutations, while fully hydrated unresolved cycles retain their reservations pending safe reconciliation. The current mode is paper-only. Read-only account integration, live trading, and a higher hard cap require separate explicit approval. [Safety invariants](SAFETY_INVARIANTS.md)

## Work from the repository

1. Read the handoff and safety invariants before changing any behavior. Use the registry and architecture to find the real entry points and tests.
2. Inspect the current working tree and reconcile HEAD with the handoff. Preserve local changes and audit exports. Treat saved audit text as a lead until verified.
3. Run focused tests against isolated fixtures before wider checks. Keep implementation and acceptance status separate.
4. Update the handoff, append the development log, and update relevant feature and roadmap rows before handing back work. Record actual commands, counts, and blockers. [Agent instructions](../AGENTS.md) · [Testing and acceptance](TESTING_AND_ACCEPTANCE.md)

## Documentation index

| Document | Use it for |
| --- | --- |
| [Current handoff](CURRENT_HANDOFF.md) | Exact next task, current checkpoint, and acceptance blockers |
| [Architecture](architecture.md) | Packages, data path, integrations, lifecycle, and diagrams |
| [Spot fee configuration](SPOT_FEE_CONFIGURATION.md) | Published estimates, account evidence, launch configuration and fee rounding |
| [Feature registry](FEATURE_REGISTRY.md) | Stable capabilities, evidence, dependencies, and status |
| [Development roadmap](DEVELOPMENT_ROADMAP.md) | History, dependencies, future work, and user approval gates |
| [Safety invariants](SAFETY_INVARIANTS.md) | Capital and financial requirements and independent audit questions |
| [Reusable components](REUSABLE_COMPONENTS.md) | Interfaces and safe reuse contracts |
| [Testing and acceptance](TESTING_AND_ACCEPTANCE.md) | Commands, test evidence, and release gates |
| [OPS-02 public soak](OPS_02_PUBLIC_SOAK.md) | Staged operator commands, thresholds and evidence |
| [Development log](DEVELOPMENT_LOG.md) | Append-only record of milestones and verification |
| [README](../README.md) · [.env example](../.env.example) | Setup, local configuration, and offline onboarding |
| [Initial architecture note](architecture-initial.md) · [Scope and safety](safety-and-scope.md) | Earlier design and project scope context |
| [Paper execution reliability](paper-execution-reliability.md) · [System reliability audit](system-reliability-audit.md) | Historical reliability rationale and findings. Check the current code and registry for their current status. |
