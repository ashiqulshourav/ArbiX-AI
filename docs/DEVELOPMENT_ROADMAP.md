# Development roadmap

The [feature registry](FEATURE_REGISTRY.md) owns stable feature IDs. The [development log](DEVELOPMENT_LOG.md) records the evidence and dates behind this sequence. The current [handoff](CURRENT_HANDOFF.md) owns the next task scope.

## Delivery to date

| Phase or Git-era work | Repository evidence | Delivered capability and acceptance status |
| --- | --- | --- |
| Foundation and Phase 1 | `87eb39d`, `5ae59e4`, `096fffc` | Initial repository and paper scope. Git labels `096fffc` Phase 1 and shows execution tracker/executor changes. The full original phase boundary is uncertain. |
| Lifecycle, paper safety and dashboard integration | `2dc8761` through `9154473` | Graceful adapter teardown, reservations and caps, reliable paper outcomes, public market data, scanner, books, paper/risk/system views and control routes. Historical phase numbers for these individual work items are unconfirmed. |
| SQLite foundation and atomic execution persistence | `5c6de6f`, `b8df2b2` | Schema, migrations, locking and atomic execution writes. The original phase labels for these commits are unconfirmed. |
| Phase 6.3, durable execution accounting | `5c46e28` | Git names durable execution accounting and desktop navigation. Historical independent acceptance evidence is unavailable. |
| Startup hydration and safe recovery | `bad5553` | Persisted runtime hydration and startup recovery. Git establishes the milestone. Its phase number is unconfirmed. |
| Phase 6.5, persistence safety | `f2cd4f8`, `d7c6c47`, `3f19af9`, `a643cc1` | Baseline restoration, incomplete-hydration protection, atomic settlement/release, API baseline configuration and verified legacy baseline onboarding workflow. The handoff reports completed delivery. ACC-01 revisits persistence boundaries across phases. |
| Phase 6.6, immutable hard maximum | `cdaab1c` | Manager-enforced USD 50 maximum with an immutable lower startup ceiling where selected. The handoff reports completed delivery. ACC-01 revisits exposure across boundaries. |
| Phase 6.7, durable capital configuration | `455c6d1` | Uses existing schema for active allocations, validation before writes, and restoration before reservation hydration. Implementation and automated verification are reported complete. Independent final capital and persistence acceptance is still pending. |
| Current documentation and governance | Checkout began at `dd9d510` | Three committed audit exports follow the implementation checkpoint. The living documents establish the evidence standard, scope and resumption point. |

Published phase labels come from Git or the implementation handoff. The roadmap leaves other historical and future phase numbers unspecified.

## Current gate and near-term sequence

1. **ACC-01 · Independent final capital safety and persistence integration acceptance.** Compare runtime, executor, manager, repository, hydration and stop paths against [AUD-01 through AUD-11](SAFETY_INVARIANTS.md#independent-capital-acceptance). Read and inspect existing tests first. Use isolated SQLite scenarios for caller authority, before/after durable and in-memory state, failure injection, exact exposure and restart. Close only when each item has a documented outcome, all required checks pass and blocking defects are resolved under an authorized task. Direct-call guard gaps and fee/exposure characterization are the immediate risks.
2. **OPS-01 · Graceful shutdown and emergency control verification.** After capital acceptance, pin down the boundaries between admission stop, adapter drain, unresolved exposure and durable recovery. Agree with the user on semantics before adding a dedicated emergency control. Acceptance includes new requests blocked before their first mutation, honest status on timed-out or incomplete cycles, and persisted reservations across stop/restart.
3. **OPS-02 · Extended paper operation.** Agree on duration, realistic market-data load and failure scenarios. Exercise venue reconnects, repeated clean and interrupted restarts, disk/write failures, allocation updates, recovery and graceful stop. Compare database snapshots and emitted diagnostics. Any unexplained accounting delta blocks a wider operating scope.
4. **MKT-01 · Safe metadata refresh.** Define venue refresh intervals and behavior for partial/stale data. Test last-known-good metadata, invalid rule changes, and freshness cutoffs before enabling automatic refresh. Keep this separate from financial fixes.

## Future development

| Area and status | Implementation strategy and dependency | Acceptance and user approval gate |
| --- | --- | --- |
| **INT-01/02 · Read-only account integration and venue permissions · BLOCKED** | After paper acceptance, design isolated per-venue private adapters and credential handling. Validate the target account, environment, permissions, revocation and supported read-only capabilities. | Explicit user approval is required before requesting credentials or calling private endpoints. Demonstrate isolated secrets and read-only scopes, including denial of order and withdrawal privileges in this stage. |
| **INT-03 · Inventory reconciliation · DEFERRED** | Compare market-engine observations with venue-reported snapshots after INT-01/02. Keep venue balances independent and record timing/provenance. | Report mismatches as evidence, with no silent overwrite or funds movement. Require user approval for any corrective financial workflow. |
| **LIVE-01 · Controlled live execution · BLOCKED** | Start only with a separately reviewed design after emergency controls, paper soak and account/inventory acceptance. Specify exchange idempotency, partial/unknown order recovery and human authority before considering any rollout. | Explicit user approval is necessary for live orders, policy, credentials, environment and pilot scope. Accept realistic failure behavior and operational controls before activation. A higher capital hard maximum requires its own approved safety design. |
| **LIVE-02 · Inventory rebalancing · DEFERRED** | Model delayed custody movement, network and exchange settlement, fees, and in-transit inventory after inventory reconciliation. | Explicit user approval for funds movement and authorization. Verify duplicate prevention, incomplete transfers and reconciliation independently from execution. |
| **MKT-02 · Additional exchange adapters · DEFERRED** | Reuse normalization and local book contracts. Extend public data first, with venue-specific failure and shutdown behavior. | Agree on venues and scope, then validate rules, sequencing, rate limits and depth. Private access follows INT-01/02 approval. |
| **MKT-03 · Opportunity quality and performance · DEFERRED** | Baseline throughput and latency after paper soak. Profile book/scanner work and evaluate sizing, stale-data impact and estimated fees with fixtures. | Demonstrate unchanged financial safety and exact Decimal outcomes, with reproducible measurements and explicit quality tradeoffs. |
| **OPS-03 · Monitoring and notifications · DEFERRED** | Start with observed failures, lifecycle and exposure. Add alerting and delivery only after agreeing on operational owners and destinations. | Prove timely actionable diagnostics and redacted payloads. External delivery and credentials require approval. |
| **OPS-04 · Production deployment and resilience · DEFERRED** | Determine trust boundary, authorization, service supervision, deployment, backups and incident response after operational acceptance. | Explicit deployment approval. Exercise backup restoration, graceful rollback, fail-closed startup, and emergency paths in an approved environment. |
| **AI-01 · AI-assisted optimization · DEFERRED** | Evaluate offline research over versioned simulated data and deterministic baselines. | Require approved datasets, reproducible evaluations and human review. Models may not override financial safety policies or authorize execution. |

The roadmap changes only with evidence or a new decision. Update the registry, log and handoff when a gate changes or a milestone is accepted.
