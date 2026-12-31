# ArbiX-AI repository instructions

## Product boundary

ArbiX-AI supports Binance Spot and USDⓈ-M Futures exclusively. The unified terminal has offline evidence for operator-controlled paper sessions, aggregate portfolio risk and confirmation-time strategy research. An explicit Start, independently configured automation, separate ledgers and durable protection apply. The ordinary paper hard ceiling is USD 50. The explicitly isolated expanded guarded research simulation supports 100 USDT per product and a combined 200 USDT exposure ceiling under the existing loss limits. Production native execution contracts remain fixture-only and live execution is build-locked. The separate Spot Testnet launcher is confined to one supervised virtual scenario and requires approval of its fresh plan. Validated strategy performance and populated-state Production acceptance remain pending. [Project master](docs/PROJECT_MASTER.md) · [Product roadmap](docs/DEVELOPMENT_ROADMAP.md#binance-product-roadmap)

Use the active guides for all current launches and acceptance. `docs/archive/` contains historical evidence and rollback references only. Preserve archived ledgers, receipts and migrations. Use a separately approved matching checkout and backup for historical recovery. [Historical archive](docs/archive/README.md)

Production is operator-controlled and continuous. Fixed entry windows and the optional post-cutoff management window belong to paper research. Before every order, independently revalidate fresh product capital, open exposure, pending orders, reservations, legal size, fees, funding, slippage and stressed risk. Paper uses its authoritative simulated ledger. Live requires actual exchange balances and margin. Commit or reserve funds atomically. Count unresolved positions toward the combined limit of 10 by default and pace independent submissions with the configured cooldown. Reject stale or ambiguous evidence. Accepted Binance-native protection is mandatory before subsequent live entries. Trading Disable and graceful shutdown preserve positions and exchange protection. Startup must reconcile owned positions, balances, orders, fills and protection before explicit enablement. [Financial invariants](docs/SAFETY_INVARIANTS.md) · [Production runbook](docs/PRODUCTION_RELEASE_RUNBOOK.md)

Use the canonical dashboard preparation command before launching a changed checkout. The active engine requires an explicit product schema and ledger path. Keep retired launch flags deny-only and exclude archived source exports and historical build output from Development and Production runtime inputs. [Local launcher](docs/CENTRAL_APPLICATION_RUNBOOK.md) · [Repository migration](docs/archive/REPOSITORY_MIGRATION.md)

## Lightweight Windows runtime

Ship the standalone runtime as precompiled engine JavaScript and prebuilt dashboard assets with only runtime dependencies. Normal use requires the supported Node runtime and a browser. Editors, coding agents, TypeScript loaders or compilers, Vite servers and test workers belong outside the runtime. Reuse shared market caches, bound retained quotes, candles, subscription counts and SQLite diagnostics, and keep idle dashboard polling slower than active position updates. Preserve the 1.5 GiB available-RAM guard and the sustained 85% CPU guard. Normal active engine RSS of roughly 150–250 MiB is a measurement goal. Compare host, engine RSS/heap/external memory and the browser separately, and label fixture, idle, and public-market results explicitly. [Architecture](docs/ARCHITECTURE.md#lightweight-standalone-runtime)

## Operator time and financial clocks

Dashboard time defaults to Asia/Dhaka and 12-hour AM/PM. Settings persists the display preference in the current browser and supports system local time, UTC and 24-hour time. Use the shared Intl formatter for operator timestamps and retain their original UTC instant for audits. Daily and monthly reporting can use the selected local calendar. Persisted timestamps, Binance request timing, execution deadlines and financial risk resets continue using the existing UTC rules.

## Before changing the repository

1. Read the project master, current handoff, safety invariants, and relevant roadmap sections. Use the feature registry and architecture to locate the affected code. [Project master](docs/PROJECT_MASTER.md) · [Current handoff](docs/CURRENT_HANDOFF.md) · [Safety invariants](docs/SAFETY_INVARIANTS.md) · [Roadmap](docs/DEVELOPMENT_ROADMAP.md)
2. Inspect the actual source, callers, tests, and current Git state before relying on a documentation or audit claim. Distinguish source observations, reported test results, and independent acceptance.
3. Preserve the architecture and financial safety invariants. Keep implementation batches focused and avoid unrelated refactoring. Use isolated temporary SQLite fixtures for persistence work.
4. Keep current work paper-only. Exchange account access, credentials, live orders, money movement, or an increase to the hard capital ceiling require their own explicit user approval and applicable safety review. Handle secrets through an approved secret-management design.
5. Keep dashboard operator policy subordinate to the existing paper admission and recovery controls. Distinguish live account availability, paper ledger balances and configured caps. Apply local edits only with a stopped, flat, healthy Development profile and preserve audit revisions and monthly loss locks.

## Implementation and verification

- Add focused coverage when the task or a regression requires it. Run the relevant checks with the documented commands. Diagnose failed tests and keep the safety checks intact. [Testing and acceptance](docs/TESTING_AND_ACCEPTANCE.md)
- Record the commands actually run, their results, the commit or working state tested, and any omissions. Report assumptions, blockers, and unfinished work. Mark a phase complete only when its stated acceptance criteria have been met.
- Label implemented, offline-verified, real-market-verified and planned work explicitly. Fixtures belong to DEMO DATA. Acceptance applies only to the tested product, workflow and evidence scope.
- After each meaningful implementation task, update the affected documents. Reconcile the registry, append a log entry, refresh the handoff, and update roadmap status when applicable. Completion requires implementation, verification, and the relevant documentation updates. [Feature registry](docs/FEATURE_REGISTRY.md) · [Development log](docs/DEVELOPMENT_LOG.md) · [Current handoff](docs/CURRENT_HANDOFF.md)

## Workspace and publication

- Preserve unrelated working-tree changes and untracked audit files. Treat audit exports as leads until verified against source and tests.
- Keep secrets, local databases and their sidecars, and temporary audit exports out of commits. Commit or push only with explicit user authorization.
- Keep Development and Production separate. Deployment requires explicit approval, a versioned release, isolated configuration and state, and a verified backup, restore and rollback procedure.
