# Repository-wide Binance-only migration

Audit of the Development checkout at `547b74e` and the completed working tree. The active product uses Binance Spot and USDⓈ-M Futures. The account-only viewer running on port 5173 at the start was left undisturbed.

## Inventory

The inventory counts regular paths from the workspace root. It searches recognized text formats and filenames. Binary files, credentials, links and unclassified browser cache files are inventoried by path only. Git and dependency stores are not walked with the working tree. Dependency manifests and lockfiles are inspected separately. Generated and historical content remains included in the workspace totals. The per-file occurrence inventory distinguishes active obsolete functionality, current Binance functionality, historical evidence, third-party metadata, and unrelated matches. Git history is a separate classification.

| Scope excluding dependency trees | Before | After |
| --- | ---: | ---: |
| Directories including the root | 1,169 | 1,170 |
| Files | 3,480 | 3,482 |
| Tracked paths physically present | 219 | 196 |
| Untracked, non-ignored paths | 0 | 25 |
| Ignored paths | 3,261 | 3,261 |

The after counts reflect an unstaged worktree. Renamed or archived items have new untracked paths until separately staged. The audit scripts and receipts are excluded from the before and after inventory. [Before file inventory](../../tmp/repository-migration-inventory/before-files.tsv) · [After file inventory](../../tmp/repository-migration-inventory/after-files.tsv) · [Before occurrences](../../tmp/repository-migration-inventory/before-occurrences.tsv) · [After occurrences](../../tmp/repository-migration-inventory/after-occurrences.tsv)

| Case-insensitive token group | Active source before | Active source after | All workspace before | All workspace after |
| --- | ---: | ---: | ---: | ---: |
| Bybit | 13 | 0 | 5,600 | 5,599 |
| OKX | 10 | 0 | 4,114 | 4,117 |
| Gate venue spellings and explicit venue contexts | 0 | 0 | 127 | 128 |
| Multi-exchange or multi-venue | 0 | 0 | 99 | 101 |
| Cross-exchange or cross-venue | 0 | 0 | 91 | 93 |
| Retired runtime configuration | 20 | 14 | 122 | 116 |
| Retired release terminology and tool identifiers | 31 | 0 | 2,365 | 2,334 |
| Retired route or API path | 1 | 1 | 41 | 41 |

Active source includes project code and tests under `apps/`, `packages/` and `scripts/`. The workspace totals also include archived evidence, this migration report and false positives. This explains why some workspace totals grew. Bare safety-gate wording is counted separately. The two OKX-looking lockfile strings occur in SHA-512 integrity values. The workspace lockfile and package manifests were unchanged.

Read-only history inspection covered 142 reachable commits. Narrow Git searches found 90 commits for Bybit, 72 for OKX and 11 for Gate, with overlap. The broader changed-line inventory counted additions and removals across 166 paths and 106 commits. Each revision can contribute separately. Git history was preserved. [History counts by path](../../tmp/repository-migration-inventory/history-by-file.tsv)

## Removed from the active product

- Replaced `apps/market-engine/src/api/prepare-paper03-dashboard.ts` with `apps/market-engine/src/api/prepare-dashboard.ts`. The verified cache moved to `tmp/arbix-dashboard`. Existing numbered cache directories and receipts stay with their recorded builds. The account viewer's previously verified bundle remains in use until that viewer closes.
- Removed the observer-only Vite proxy and public development-server escape hatch from `apps/dashboard/vite.config.ts`. The canonical Fastify launcher is the serving path.
- Removed the implicit database path, retired application ID defaults, scanner history migrations and unused old onboarding functions from `apps/market-engine/src/persistence/database.ts`. Spot, USDⓈ-M Futures and guarded research pass their own schemas and paths explicitly. The original SQL and migration identities are preserved. The existing writer-marker recovery remains available.
- Archived nine root review files and the thirteen text exports from `inspection/` byte-for-byte under [source-audits](source-audits/). Removed the empty `inspection/` directory after moving its contents. The old adapter and scanner exports had no product imports.
- Moved ignored generated folders `apps/dashboard/dist` and `tmp/arbix-local-dashboard` to `tmp/archive-retired-artifacts` as historical output. Preserved dated validation, ledger, tape and rollback material in its original location. Historical files did not become runtime inputs.

Active project code under `apps/`, `packages/` and `scripts/` decreased by 503 lines, including test code. Ignored output and archived text are outside that count. The root `.gitignore` now omits the stray PowerShell wrapper around its existing rules.

## Remaining references

- `apps/market-engine/src/api/server-config.ts` retains seven occurrences of retired names in the launch guard. `apps/market-engine/src/api/server-config.test.ts` keeps four occurrences and `apps/market-engine/src/spot/spot-paper-runtime.test.ts` keeps three to exercise the guard and its compatibility with an explicitly disabled flag.
- `apps/market-engine/src/api/local-dashboard.test.ts` names retired paths to verify they stay unreachable. It imports no retired route handler.
- `pnpm-lock.yaml` retains integrity strings. `ws` remains a production dependency of the Binance order-book adapter.
- `docs/TESTING_AND_ACCEPTANCE.md`, `docs/archive/` and historical paths under `tmp/` retain exact past commands, receipts and migration evidence. A historical SQLite reader can use a verified copy in the matching Git checkpoint. Current launchers do not ingest those artifacts.

## Verification performed

Commands used the installed dependencies and ran serially. The engine migration test used the normal Windows process environment for its existing local child-process writer checks.

| Working directory | Command or check | Result |
| --- | --- | --- |
| Engine | `node ./node_modules/vitest/vitest.mjs run src/api/local-dashboard.test.ts src/api/server-config.test.ts src/config/spot-fee-config.test.ts src/sessions/binance-execution.test.ts --maxWorkers=1 --no-file-parallelism` | 37 passed |
| Engine | `node ./node_modules/vitest/vitest.mjs run src/persistence/database.test.ts --maxWorkers=1 --no-file-parallelism` | 10 passed |
| Engine | `node ./node_modules/vitest/vitest.mjs run src/spot/spot-paper-runtime.test.ts --maxWorkers=1 --no-file-parallelism -t 'archive\|legacy and Spot\|server-owned Binance\|latched after an uncommitted'` | 3 passed |
| Engine | `node ./node_modules/vitest/vitest.mjs run src/futures/futures-paper-runtime.test.ts --maxWorkers=1 --no-file-parallelism -t 'original ledger binding\|exposes real ledger data'` | 2 passed |
| Dashboard | `node ./node_modules/vitest/vitest.mjs run src/pages/TradingTerminal.test.tsx --maxWorkers=1 --no-file-parallelism -t 'shared sidebar\|Spot emergency control'` | 2 passed |
| Engine and Dashboard | `node ./node_modules/typescript/bin/tsc --noEmit` in each package | Both passed after restoring one type-only test import |
| Workspace | Compare direct manifest specifiers to lockfile importers and installed package versions or workspace links | 22 entries verified |
| Workspace | `node tmp/repository-migration-inventory/check-packaging.cjs`, `node --check scripts/production-bootstrap.mjs` and PowerShell launcher parsing | Three Production entry modules traced to 76 runtime sources and four external packages. Both launchers parsed. |

The dashboard publication checks used fixtures and did not run Vite. No new Production release, live application, feed, authenticated request or operator ledger was created. [Current handoff](../CURRENT_HANDOFF.md)
