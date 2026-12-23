# Historical archive

**Historical evidence only.** The active ArbiX-AI product supports Binance Spot and USDⓈ-M Futures exclusively. Start with the [current handoff](../CURRENT_HANDOFF.md) and [central launcher guide](../CENTRAL_APPLICATION_RUNBOOK.md). Archived configurations, routes, commands, venues and verdicts apply to their recorded checkpoints.

| Record | Scope |
| --- | --- |
| [Historical acceptance evidence](TESTING_AND_ACCEPTANCE.md) | Original paper, safety, market, resource and early terminal results, including failed and pending verdicts |
| [Historical handoff](CURRENT_HANDOFF.md) and [development log](DEVELOPMENT_LOG.md) | Prior checkpoints, measurements and implementation decisions |
| [Historical roadmap](DEVELOPMENT_ROADMAP.md) and [feature registry](FEATURE_REGISTRY.md) | Stable feature IDs, earlier requirements and original acceptance boundaries |
| [Historical architecture](ARCHITECTURE.md), [initial notes](architecture-initial.md) and [component inventory](REUSABLE_COMPONENTS.md) | Runtime context for the corresponding Git checkout |
| [Historical safeguards](SAFETY_INVARIANTS.md), [execution reliability review](paper-execution-reliability.md) and [system reliability audit](system-reliability-audit.md) | Original financial safety and recovery findings |
| [Historical product reference](LEGACY_ARBITRAGE_REFERENCE.md), [fee evidence](SPOT_FEE_CONFIGURATION.md) and [Windows cutover record](CENTRAL_APPLICATION_RUNBOOK.md) | Earlier configuration, pricing evidence and migration context |
| [Documentation migration audit](MIGRATION_AUDIT.md) | Original matching locations and classifications |
| [Repository migration audit](REPOSITORY_MIGRATION.md) | Before and after workspace counts, exact occurrence inventories and runtime cleanup verification |
| [Source audit exports](source-audits/) and [retired schema definitions](retired-paper-schema.ts.txt) | Original root review diffs, inspection exports and the historical SQLite migrations. These files are evidence for the recorded checkpoints. |

PAPER-03 execution acceptance and extended OPS-02 acceptance remained pending at retirement. Their verdicts stay with the retired product. Current acceptance has its own Binance-specific scope. [Current acceptance](../TESTING_AND_ACCEPTANCE.md)

## Source checkpoint

Git checkpoint `91ad170` retains the removed runtime and repository paths. The trial and audit records identify more specific checkpoints where applicable. A source path displayed beside an archived source link belongs to the revision recorded in that evidence. For read-only inspection use `git show <recorded-commit>:<repository-path>`. Preserve original ledgers, WAL/SHM files, writer markers, migrations, receipts and latches. Any separately authorized historical reproduction or recovery uses a matching isolated checkout and a verified backup. Current writer recovery and release rollback are documented in the active guides. [Current writer ownership](../SAFETY_INVARIANTS.md#writer-ownership) · [Current Production rollback](../PRODUCTION_RELEASE_RUNBOOK.md#backup-update-and-rollback)

Checkpoint `547b74e` contains the original `apps/market-engine/src/persistence/database.ts` and `database.test.ts`, the original review paths and the publication tool used by the older numbered dashboard receipts. The retired ledger migration definitions retain their original names, versions and exchange identities for historical interpretation. Use the matching checkout on a verified copy when historical migration or restoration is authorized. Current Spot, Futures and guarded research have separate application IDs and migrations. The shared writer-lock recovery command only handles ownership markers.

## Retired operator guides

The following obsolete guides were removed from the active tree. Use the Git objects below only for historical receipt interpretation or separately approved rollback review.

| Retired file | Original committed document |
| --- | --- |
| `docs/PAPER_03_OPERATOR_RUN.md` | `git show 6223287:docs/PAPER_03_OPERATOR_RUN.md` |
| `docs/OPS_02_PUBLIC_SOAK.md` | `git show 6223287:docs/OPS_02_PUBLIC_SOAK.md` |
| `docs/safety-and-scope.md` | `git show 6223287:docs/safety-and-scope.md` |
