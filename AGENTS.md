# ArbiX-AI repository instructions

## Product boundary

ArbiX-AI is a Binance-only Spot and USDⓈ-M Futures trading ecosystem under development. The unified terminal has offline evidence for operator-controlled paper sessions, aggregate portfolio risk and confirmation-time strategy research. An explicit Start, independently configured automation, separate ledgers, durable protection and the combined USD 50 hard ceiling apply. Binance native execution contracts are fixture-only and the live gate is build-locked. Supervised market acceptance, validated strategy performance and Production packaging remain pending. Treat archived cross-exchange tools and PAPER-03 / OPS-02 results as historical research and recovery material. Preserve their ledgers, receipts, migrations and rollback references. [Project master](docs/PROJECT_MASTER.md) · [Product roadmap](docs/DEVELOPMENT_ROADMAP.md#binance-product-roadmap)

## Before changing the repository

1. Read the project master, current handoff, safety invariants, and relevant roadmap sections. Use the feature registry and architecture to locate the affected code. [Project master](docs/PROJECT_MASTER.md) · [Current handoff](docs/CURRENT_HANDOFF.md) · [Safety invariants](docs/SAFETY_INVARIANTS.md) · [Roadmap](docs/DEVELOPMENT_ROADMAP.md)
2. Inspect the actual source, callers, tests, and current Git state before relying on a documentation or audit claim. Distinguish source observations, reported test results, and independent acceptance.
3. Preserve the architecture and financial safety invariants. Keep implementation batches focused and avoid unrelated refactoring. Use isolated temporary SQLite fixtures for persistence work.
4. Keep current work paper-only. Exchange account access, credentials, live orders, money movement, or an increase to the hard capital ceiling require their own explicit user approval and applicable safety review. Handle secrets through an approved secret-management design.
5. Keep dashboard operator policy subordinate to the existing paper admission and recovery controls. Distinguish live account availability, paper ledger balances and configured caps. Apply local edits only with a stopped, flat, healthy Development profile and preserve audit revisions and monthly loss locks.

## Implementation and verification

- Add focused coverage when the task or a regression requires it. Run the relevant checks with the documented commands. Diagnose failed tests and keep the safety checks intact. [Testing and acceptance](docs/TESTING_AND_ACCEPTANCE.md)
- Record the commands actually run, their results, the commit or working state tested, and any omissions. Report assumptions, blockers, and unfinished work. Mark a phase complete only when its stated acceptance criteria have been met.
- Label implemented, offline-verified, real-market-verified and planned work explicitly. Fixtures belong to DEMO DATA. A public market-data check establishes only what was observed, and a historical multi-venue result cannot certify a Binance-only flow.
- After each meaningful implementation task, update the affected documents. Reconcile the registry, append a log entry, refresh the handoff, and update roadmap status when applicable. Completion requires implementation, verification, and the relevant documentation updates. [Feature registry](docs/FEATURE_REGISTRY.md) · [Development log](docs/DEVELOPMENT_LOG.md) · [Current handoff](docs/CURRENT_HANDOFF.md)

## Workspace and publication

- Preserve unrelated working-tree changes and untracked audit files. Treat audit exports as leads until verified against source and tests.
- Keep secrets, local databases and their sidecars, and temporary audit exports out of commits. Commit or push only with explicit user authorization.
- Keep Development and Production separate. Deployment requires explicit approval, a versioned release, isolated configuration and state, and a verified backup, restore and rollback procedure.
