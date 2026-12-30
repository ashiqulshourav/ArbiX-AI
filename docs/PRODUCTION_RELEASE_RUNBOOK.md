# ArbiX Production release candidate

Production files go outside the Development checkout under `ArbiX-Production\releases\<version>`. Mutable configuration, databases, logs and backups belong under the separate `ArbiX-Production\state` directory. Use the system Node runtime with the ABI in the release manifest. Each release carries its dashboard, transpiled runtime and installed runtime dependencies. It uses no files from the active Development tree. The launcher refuses live trading.

## Stage and verify

From the Development checkout, verify the canonical dashboard and prepare it only if its bundle is stale. Stage a new immutable version with the existing dependencies. The staging command prints the exact folder. [Bundle verification](CENTRAL_APPLICATION_RUNBOOK.md#prepare-and-launch)

The stager requires the verified canonical bundle in the current Development cache. It packages the reachable Binance runtime modules and their dependencies. Previous releases, databases and receipts remain with their recorded rollout and rollback procedures.

```powershell
Push-Location .\apps\market-engine
node --import tsx src/api/stage-production.ts 0.1.0-rc.1
Pop-Location
```

Copy only the verified staging folder into a new, previously absent Production version directory. Do not copy Development databases, environment, dependencies from other builds or old browser profiles. In the new release folder verify it independently and preview it only after the existing port 5173 session closes. Read-only preview opens no financial ledger. With no Production paper config, the launcher defaults to preview.

```powershell
.\Start-Arbix.ps1 -Verify
.\Start-Arbix.ps1 -Preview
```

The verifier checks every shipped file against the manifest and opens an in-memory database using the bundled SQLite native module. Hashes detect artifact drift. Establish release authenticity by retaining the manifest SHA-256 in an independent trusted record. No automatic deployment, Production trading or Windows startup task is installed.

Candidate `0.1.0-rc.1` was prepared in `D:\Dream\arbix-ai-starter\ArbiX-Production\releases\0.1.0-rc.1`. Its artifact verification, native SQLite, read-only Chromium start and backup lock denial passed. A populated-state backup, restore and rollback rehearsal is still required before deployment. [Acceptance record](TESTING_AND_ACCEPTANCE.md#consolidated-task-4-release-candidate)

Candidate `0.1.0-rc.4` is staged under `tmp/lightweight-paper-20261230/standalone/releases/0.1.0-rc.4`. Plain Node ran the precompiled server and verified dashboard on two isolated, automation-off paper ledgers in STOPPED. That smoke launch closed cleanly. Normal operation requires no editor, agent, TypeScript loader or compiler, Vite server, or test worker. The standalone paper profiles and the experimental Development cohort retain separate state. [Most recent acceptance](TESTING_AND_ACCEPTANCE.md#december-30-execution-blockers-and-lightweight-standalone)

## State and operator validation

The release creates separate `state\config`, `state\database`, `state\logs` and `state\backups` directories on first use. Store foreground launcher logs and acceptance receipts in the logs directory. Configuration is a local `state\config\paper.json` object of string-valued settings. Enable only explicitly reviewed paper profiles and leave automation off for baseline. Spot and Futures ledger filenames are fixed separately in Production state. Place reviewed Futures, catalogue and research input in `state\config\futures.json`, `catalogue.json` and `research.json` as applicable. Use Production-local references in those files. Keep credentials absent. [Supervised paper steps](TRADING_SESSION_RUNBOOK.md)

## Backup, update and rollback

1. Drain the session, verify **SAFE TO EXIT**, close the launcher with Enter and confirm port 5173 and both SQLite writer markers are released.
2. Run `.\Start-Arbix.ps1 -Backup` from the installed version. The launcher acquires the Production session lock, refuses unresolved writer markers and stages SQLite online-backup copies with verified integrity, then publishes a separate timestamped folder with its config and version receipt. Copy reviewed inputs from `state\config` separately and record their hashes. Inspect the backup receipt and confirm the expected ledgers are present before an upgrade.
3. Place the next release in a different version directory. Verify it and test an isolated copy of your backup before letting it open original state. Confirm application IDs, schema compatibility, allocations, balances, reservations, run latches and verified shutdown. Keep the old version and backup available.
4. For rollback, close the candidate fully. If any schema migration or state mutation occurred, keep the candidate state for audit and restore a verified compatible backup into a newly isolated state folder. Confirm ledger and configuration identity before changing the active state folder. Reopen the previous verified launcher with automation off and reconcile before any Start. No script overwrites a live ledger or silently downgrades a schema.
