# Current handoff

| Field | Current state |
| --- | --- |
| Date | 2026-12-17 |
| Checkout at documentation review | `dd9d510` on `main`, **Add capital allocation review artifacts** |
| Implementation checkpoint | `455c6d1`, **Persist capital allocation settings**. The intervening commit adds three audit exports. |
| Current phase | Phase 6.7 implementation and automated verification reported complete. Independent capital safety and persistence integration acceptance pending. |
| Last completed implementation | Exact, durable capital allocation configuration and safe startup restoration using the existing SQLite configuration table. |
| Latest reported checks | 496 market-engine tests, 61 dashboard tests, 352 focused engine tests already included in the 496. Typecheck, production build and Git diff checks passed. |
| Operational scope | Public spot data and paper accounting. Local diagnostics, capital configuration and paper lifecycle API. |

Read the [project master](PROJECT_MASTER.md) and [safety invariants](SAFETY_INVARIANTS.md) before changing code. Use the [roadmap](DEVELOPMENT_ROADMAP.md) and [testing guide](TESTING_AND_ACCEPTANCE.md) for acceptance decisions and record new evidence in the [development log](DEVELOPMENT_LOG.md).

## Next task · ACC-01

Perform **independent final capital safety and persistence integration acceptance**. Review every question AUD-01 through AUD-11 and report its result. Each question has a source lead and a required check in the [audit matrix](SAFETY_INVARIANTS.md#independent-capital-acceptance). This is an acceptance task. Record any blocking implementation work separately with a minimal reproduction, impact and proposed scope for user review.

1. Inspect Git, normal API wiring, runtime construction, executor calls and standalone test composition. Inventory the actual authority to create/associate/rollback/release reservations, persist cycles, mutate wallet or risk, and change limits. Identify entry points and commitment boundaries.
2. Read existing fixtures and fill only substantiated test gaps. Verify reservation-before-wallet ordering and terminal commit-before-memory release for paired, zero-fill and recovered cycles. Exercise SQLite transaction abort, retry and restart after durable commit. Verify direct manager and repository calls around committed and uncommitted cycles.
3. Verify persisted capital configuration, startup precedence, missing venue allocations, legacy release validation, malformed hydration, and writable health after persistence failure. Assert diagnostics, preserved rows and reservations, and that valid fully hydrated unresolved reconciliation remains possible.
4. Measure exact buy/sell quote, fee, inventory and reserved amounts for divergent prices, fee assets, partial fills and recovery. Verify both venue and global bound calculations. Exercise graceful stop with unresolved exposure and compare runtime status, database rows and reopened reservations.
5. Record each outcome with caller, code location, commands, actual results, and reproducible before/after state. Run the focused and full verification in [Testing and acceptance](TESTING_AND_ACCEPTANCE.md#commands). Update the registry, log, roadmap and handoff when evidence changes.

## Unresolved findings and source map

| Area | Current source observation | Relevant files |
| --- | --- | --- |
| Runtime and standalone authority | Runtime supplies capital management. Standalone executor dependencies are optional. Verify every reachable composition and its durable side effects. | [Runtime](../apps/market-engine/src/runtime/market-engine-runtime.ts) · [Executor](../apps/market-engine/src/portfolio/paper-trade-executor.ts) · [API runtime](../apps/market-engine/src/api/server-runtime.ts) |
| Repository create and manager release/rollback | Repository cycle creation lacks an independent aggregate exposure comparison. Manager release and rollback rely on in-memory state/ownership rather than durable settlement evidence. Integrated financial consequences remain open. | [Cycle creation](../apps/market-engine/src/persistence/execution-persistence-repository.ts#L653) · [Manager](../apps/market-engine/src/portfolio/capital-allocation-manager.ts#L359) |
| Persistence failure, restart and legacy history | Normal path uses transaction-before-memory and validates hydration. Confirm cross-layer fail-closed behavior, early configuration restore and conservative legacy releases in failure scenarios. | [Repository](../apps/market-engine/src/persistence/execution-persistence-repository.ts) · [Database](../apps/market-engine/src/persistence/database.ts) · [Onboarding](../apps/market-engine/src/persistence/legacy-wallet-baseline-onboarding.ts) |
| Both legs, fees and graceful stop | Current reservation amount originates from buy quote cost including fee estimates. Confirm conservative two-venue accounting and that unresolved holds are retained and reported during shutdown. | [Fees](../apps/market-engine/src/config/trading-fees.ts) · [Tracker](../apps/market-engine/src/runtime/execution-tracker.ts) · [Shutdown](../apps/market-engine/src/api/server-shutdown.ts) |

Start with [capital manager tests](../apps/market-engine/src/portfolio/capital-allocation-manager.test.ts), [executor integration tests](../apps/market-engine/src/portfolio/paper-trade-executor.test.ts), [repository tests](../apps/market-engine/src/persistence/execution-persistence-repository.test.ts), [database tests](../apps/market-engine/src/persistence/database.test.ts), [runtime tests](../apps/market-engine/src/runtime/market-engine-runtime.test.ts), [API tests](../apps/market-engine/src/api/app.test.ts) and [shutdown tests](../apps/market-engine/src/api/server-shutdown.test.ts).

## Acceptance and prohibited actions

- Accept only when every audit question has a defensible disposition and reproducible evidence, no unresolved critical defect remains, and all required checks pass. A confirmed defect that blocks acceptance warrants a concrete reproducer, exposed caller boundary, expected result and focused follow-up.
- No known access or dependency blocker prevents starting the review with source and isolated fixtures. Independent acceptance evidence is the outstanding gate. Static guard gaps alone establish neither an end-to-end capital breach nor public HTTP reachability.
- Preserve the USD 50 hard maximum, lower configured ceilings, independent wallets, fail-closed hydration and durable exposure records. Never use the actual application database for development tests or reset/reseed financial records.
- Do not request credentials, call private exchange endpoints, implement live orders or move funds. Do not change financial behavior during initial acceptance without an authorized follow-up. Preserve unrelated working changes and audit files. Commit and push only with explicit authorization.
