# Development log

This log preserves chronological implementation and acceptance evidence. The Binance-only product direction supersedes archived cross-exchange release gates. Historical tests, PASS/FAIL verdicts and unresolved gates keep their original scope. [Current handoff](CURRENT_HANDOFF.md) · [Roadmap](DEVELOPMENT_ROADMAP.md#binance-product-roadmap)

Append entries in chronological order. Retain previous entries and append a correction when a later review changes the evidence. Record dates with the tested commit or worktree scope, registry IDs, changed paths, decisions, safety effects, actual commands and results, limitations, and remaining work.

This initial history was reconstructed from first-parent Git history and source and test inspection on 2026-12-17. Dates in the historical entries are Git commit dates. Changed paths are grouped where several commits form one milestone. Historical test filenames establish coverage additions. A run is recorded only where the handoff reports a result. To inspect the full path set, run `git show --name-status <commit>`.

## 2026-12-11 · Foundation and Phase 1

- **Commits and files** · `87eb39d` initial workspace, `5ae59e4` README, `096fffc` tracker, tracker tests and paper executor. Earlier architecture notes are preserved in the [archive](architecture-initial.md).
- **Decision and safety** · Establish separate market-data and paper execution responsibilities, then represent execution as tracked paired cycles. EXE-01/02. The full Phase 1 scope is unclear beyond the commit title and affected files.
- **Verification and remaining work** · Tracker tests appear in Git. Historical invocation and counts are unavailable. Subsequent commits developed lifecycle, exposure ownership and persistence.

## 2026-12-11 · Lifecycle, allocation and paper execution

- **Commits and files** · `2dc8761`, `3e9594c`, `d970c6a`, `dbf84c1`, `da73160`, `0844cc0` and `07be2c3` changed runtime/tracker, WebSocket adapters, capital manager, executor and corresponding tests.
- **Decision and safety** · Add explicit lifecycle, async adapter teardown, capital reservation IDs, idempotent release, configurable limits, explicit zero-fill resolution and conservative handling of recovery/tracker failures. LIFE-01, CAP-01/02 and EXE-01–03.
- **Verification and remaining work** · Test edits cover shutdown, manager and paper execution scenarios. Historical commands and counts are unavailable. These milestones preceded durable wallet/execution state and the later immutable ceiling.

## 2026-12-11 to 2026-12-12 · Reliability and operator dashboard

- **Commits and files** · `e6cf3bc` changed discovery/rules, public adapters, scanner, runtime, API and related tests and added the [system audit](system-reliability-audit.md). `e85ca26`, `ffc4fea`, `83bcff5`, `214d493`, `153c46e`, `f1e7de9`, `128d77a` and `9154473` introduced and expanded the dashboard app, wire API module, shell, tests and page views.
- **Decision and safety** · Expose real public market data and paper diagnostics and then add guarded paper lifecycle controls. “Live Data” in `ffc4fea` refers to public data. MD-01–07, ARB-01/02, API-01 and UI-01–07.
- **Verification and remaining work** · Git records adapter, discovery, trading-rule and API/dashboard fixtures. Historical run commands and counts are unavailable. Some reliability audit risks changed after durable persistence. Remote operational acceptance remains pending.

## 2026-12-12 · SQLite foundation and atomic execution writes

- **Commits and files** · `5c6de6f` added database, migrations, database tests, package dependency/lockfile and ignore rules. `b8df2b2` added the execution persistence repository and tests and linked capital, executor, wallet, tracker and runtime.
- **Decision and safety** · Store paper financial history in SQLite with transactional write paths and exact decimal storage. DB-01/02.
- **Verification and remaining work** · Database and repository tests added. Historical invocations and counts are unavailable. Durable risk accounting and safe restart hydration followed.

## 2026-12-12 · Phase 6.3 accounting and startup hydration

- **Commits and files** · `5c46e28` changed execution persistence/executor and desktop shell. `bad5553` wired API startup, repository, executor, wallet, risk/cooldown, capital, tracker and runtime restoration.
- **Decision and safety** · Persist execution accounting and hydrate runtime from stored paper history. EXE-02, DB-03/04, UI-01.
- **Verification and remaining work** · Covered by repository and executor test edits. Historical commands and counts are unavailable. The following milestones addressed original wallet balances, incomplete hydration and release ordering.

## 2026-12-17 · Phase 6.5 baseline, settlement and onboarding

- **`f2cd4f8` · Wallet baseline and hydration protection** · Database migration, repository, runtime, executor and their tests. Preserve seeded assets and block write entry points after incomplete hydration. WAL-02, DB-04.
- **`d7c6c47` · Atomic settlement** · Repository, executor, runtime and executor tests. Commit terminal outcome, durable release and context flags atomically, with the manager release following commit. DB-02, CAP-02, EXE-02/03.
- **`3f19af9` · API wallet config** · Environment sample and README, server/runtime startup, baseline config loader, repository, runtime, and tests. Parse venue-local balances and reject divergence from the persisted baseline. WAL-02, API-01.
- **`a643cc1` · Legacy onboarding** · README and package script, database, repository, onboarding service and CLI, runtime, and executor tests. Add read-only assessment and token-bound, locked apply with verified backup. v1 upgrade and baseline write occur in one transaction for v1 stores. Untouched balances require operator attestation. DB-05.
- **Verification and remaining work** · Git records focused baseline, rollback, restart, legacy and hydration tests. Exact historical commands and results for each individual commit are unavailable in this log. The Phase 6.7 full baseline provides the latest reported automated evidence; ACC-01 reviews cross-file safety.

## 2026-12-17 · Phase 6.6 immutable capital ceiling

- **Commit and files** · `cdaab1c`, environment sample and README, server runtime and API tests, capital config and tests, capital manager and tests, executor tests.
- **Decision and safety** · Reject ceilings above USD 50 at the manager boundary. An explicitly lower positive startup ceiling is immutable in process. CAP-01.
- **Verification and remaining work** · Git records boundary and startup test changes. Exact historical commands/counts for this commit are unavailable. ACC-01 covers aggregation, persistence and alternate caller paths. Raising the cap would require a separate approved safety design.

## 2026-12-17 · Phase 6.7 durable capital settings

- **Commit and files** · `455c6d1`, `Persist capital allocation settings`. Environment sample, README, server runtime test, capital config and tests, persistence repository, legacy onboarding, capital manager and tests, executor tests and market runtime.
- **Decision and safety** · Reuse the existing configuration table. Persist exact active global and per-exchange amounts before publishing to memory, restore settings before validating reservations, and require explicit allocation evidence where legacy exposure lacks settings. Keep the USD 50 hard maximum and lower startup ceiling constraints. CAP-03, DB-04.
- **Reported verification** · Market engine full suite 496 passed, dashboard 61 passed, focused engine selection 352 passed as a subset of the 496. The handoff also reports passing typecheck, build and Git diff checks. Individual command transcripts are unavailable. [Commands and evidence](TESTING_AND_ACCEPTANCE.md)
- **Remaining work** · Independent cross-file capital safety and persistence integration acceptance under ACC-01. Verify direct manager and repository paths, settlement ordering and restart, fail-closed mutations, fee and exposure bounds, and graceful drain.

## 2026-12-17 · Audit artifacts and living documentation

- **Commit and files** · `dd9d510` added three capital and persistence audit exports. The documentation worktree starts from that checkout and adds root agent instructions and the nine living docs, updates the README and preserves the initial architecture under a distinct archive name.
- **Decision and safety** · Separate source observations, reported regression results and independent acceptance. The audit matrix differentiates static guard gaps from unproven integration outcomes. Establish paper-only scope, owner approvals and append-only evidence updates.
- **Verification and remaining work** · Ran `git diff --check` and an in-memory Python check of the Markdown links, source references, registry counts, preserved-file hashes and Git scope. Both passed. The documentation task did not rerun the implementation suites. Execute ACC-01 next.

## 2026-12-17 · ACC-01 capital safety and persistence integration

- **Scope and files** · Verified the working tree based on `41e5876`. Changed the persistence repository, legacy onboarding adapter, capital manager, executor, risk manager and cooldown, runtime, execution tracker, and repository/executor/runtime tests. Updated the README and the living architecture, registry, safety, roadmap, testing, and handoff docs. Schema and dependency versions remain as published.
- **Confirmed defects and decisions** · Persistent execution could omit capital management or use an unbound manager. Repository admission skipped aggregate configurations, and a direct manager call could release or roll back a committed hold. The buy-only reservation formula understated the sell leg, and write failures could leave speculative risk or allow further work. A tracker timestamp and its durable cycle timestamp could also diverge. Bound persistent execution to its repository, wrote wallet batches only under valid holds, required top-level settlement evidence, and restored conservative legacy exposure in memory without rewriting it. A failed startup legacy release rolls back initial capital settings in the same transaction.
- **Safety evidence** · See the disposition of all eleven audit items. Fixtures cover normal and alternate callers, loss of a creation acknowledgement, direct repository attempts, transaction rollback, first wallet writes, insufficient inventory, repricing, restart, and unresolved holdings after API Stop. [Audit matrix](SAFETY_INVARIANTS.md#independent-capital-acceptance)
- **Commands and results** · `pnpm --filter @arbix/market-engine exec vitest run src/config src/api src/persistence src/runtime src/portfolio` passed 368 tests, included within the 512 tests passed by `pnpm --filter @arbix/market-engine exec vitest run`. `pnpm --filter @arbix/dashboard test` passed 61 tests. `pnpm --filter @arbix/market-engine typecheck`, `pnpm typecheck`, `pnpm build` and `git diff --check` passed. Restricted Windows subprocess checks were rerun with normal permissions. Engine tests used only memory and temporary files.
- **Limitations and next task** · The larger fee-inclusive venue charge is held on each exchange. Repriced fills or recovery above a hold require operator review, and a conflicting legacy store remains fail-closed. Dedicated emergency control and extended paper operation remain future work. Resume with OPS-01. [Current handoff](CURRENT_HANDOFF.md)

## 2026-12-17 · OPS-01 graceful shutdown and emergency control

- **Scope and files** · OPS-01 working tree based on `7074698`. Updated the runtime, tracker, executor, persistence repository, discovery cancellation, API controls and signal coordinator, and dashboard client, shell and styles. Added runtime, signal, API client and shell regressions. Updated the README and living documentation.
- **Decision and safety** · Commit an armed marker and emergency latch using the existing SQLite runtime-state table. An explicit emergency stop or expired drain blocks new paper execution and begins bounded feed teardown. Preserve all holds and committed wallet activity. A failed latch write leaves the in-process gate active and a previously armed file-backed run blocked on restart. Reset requires safe reconciliation and confirmed teardown and leaves the engine stopped.
- **Commands and results** · The focused engine command in the testing guide passed 348 tests. `pnpm --filter @arbix/dashboard exec vitest run src/components/shell.test.tsx src/api.test.ts` passed 24 tests. `pnpm --filter @arbix/market-engine exec vitest run` passed 520 tests and `pnpm --filter @arbix/dashboard test` passed 65 tests. Focused results are included in those full counts. `pnpm typecheck`, `pnpm build` and `git diff --check` passed. [Exact commands and evidence](TESTING_AND_ACCEPTANCE.md#ops-01-checkpoint)
- **Limits and next task** · Restart protection requires a durable latch or armed marker. Reconciliation remains in process. OPS-02 covers extended paper workloads, public-feed faults and restart drills. [Current handoff](CURRENT_HANDOFF.md)

## 2026-12-17 | OPS-02 extended paper operation and restart

- **Scope** | Completed deterministic workload, child-process restart and adapter fault validation in the worktree based on `0f81166`. Added the standalone operator-run public spot soak with an isolated database and JSONL telemetry.
- **Confirmed defects** | Persistent wallet transactions were assigned different IDs in memory and SQLite. An untouched pending leg could block restart after the other leg committed. A persistent fingerprint could fall out of the transient cache and allow a duplicate trade. OKX discarded linked sequence resets. The changes align committed IDs, restore pending quantities, keep durable-session fingerprints, and accept linked resets with existing gap recovery. [OKX sequence rules](https://app.okx.com/docs-v5/en/#order-book-channel)
- **Acceptance** | Focused engine 146 and dashboard 31 passed. Full engine 523 and dashboard 66 passed. Typecheck, production build and Git diff checks passed. The deterministic workload exercised a real child SIGKILL and a SQLite settlement failure with retention of the active hold. The short BTC probe had 19 of 19 fresh polls and clean teardown. [Commands and measured results](TESTING_AND_ACCEPTANCE.md#ops-02-regression-evidence)
- **Next action** | Obtain approval for the 30-minute BTC stage, capture the required evidence, then review the 2-hour and 24-hour stages in order. Keep OPS-02 at TESTED until the operational criteria pass. [Operator procedure](OPS_02_PUBLIC_SOAK.md) [Current handoff](CURRENT_HANDOFF.md)

## 2026-12-17 | OPS-02 development startup and writer recovery

- **Diagnosis**. A December 12 writer marker named absent PID 2264. The Windows API on port 3001 was running diagnostics after a failed SQLite open. The operator latch shown by that process was transient. The saved application state contained no latch or executions.
- **Fixes**. Replaced forceful watcher signaling with IPC shutdown and wait-for-exit. Development startup and reload require explicit Start. Added supervised local stale-lock recovery with owner-liveness and concurrency checks. A startup-blocked diagnostic session reports its unavailable repository without asserting an operator latch.
- **Evidence**. Recovered the application marker with matching database, WAL and SHM hashes. The normal API and Vite proxy reopened successfully. Isolated tests exercised repeated restarts, a real SIGKILL, a durable latch and reset, competing ownership and simultaneous recovery. Windows Ctrl+C stopped active public adapters and released the isolated writer. Full engine 527, dashboard 67, typecheck, production build and Git diff check passed. [Commands and observations](TESTING_AND_ACCEPTANCE.md#ops-02-development-startup-evidence)
- **Next gate**. OPS-02 remains TESTED. Approve the 30-minute BTC stage before proceeding to the 2-hour and 24-hour stages. [Current handoff](CURRENT_HANDOFF.md)

## 2026-12-17 | OPS-02 BTC public-feed soak attempt

- Approved BTC/USDT, one API poll per second on Binance, Bybit and OKX. Ran clean `8cdc817` with an isolated SQLite database, API port 31867 and dedicated browser observation. The early argument-validation retry made no exchange or database connection.
- **FAIL.** All four drills passed. Unplanned shared feed degradation exceeded 60 s after 24m 09.6s of measured operation, with 1,157 of 1,222 regular polls fresh. Windows connectivity changes coincided with the terminal failure. Cleanup closed all sockets and released the database and lock. The application SQLite file and sidecars stayed byte-identical.
- Fixed soak reporting to include terminal outages in the maximum and record the measured window and affected books. Two focused tests, workspace typecheck, and Git diff check passed. Repeat the 30-minute stage on stable connectivity before requesting longer-stage approval. [Full attempt evidence](TESTING_AND_ACCEPTANCE.md#ops-02-30-minute-btc-attempt)

## 2026-12-18 | OPS-02 BTC repeat stopped at initialization

- Ran the authorized repeat on clean `f950b02`. The isolated three-venue preflight passed 19/19 after a Binance handshake retry. The previous writer was gone and no competing API was present at launch.
- **FAIL.** Binance port 9443 reset and never synchronized before the 60-second deadline. The runner exited 1 after 64.522 s overall with 0 s measured. Bybit and OKX synchronized. No financial writes, runtime crashes or unhandled errors occurred. Sockets, SQLite and the soak lock were released. The application files matched their preflight hashes.
- Post-failure Binance probes received depth on one of two 9443 connections and zero of two 443 connections. Public REST depth responded. Restore stable 9443 delivery, run the short preflight and repeat the 30-minute stage once before considering a longer run. [Repeat evidence](TESTING_AND_ACCEPTANCE.md#ops-02-30-minute-btc-repeat)

## 2026-12-19 | OPS-02 Binance connectivity and handshake deadline

- Standalone Binance probes reproduced intermittent TLS stalls after TCP connected on both ports. On successful handshakes, the existing adapter synchronized and advanced BTC/USDT. The market-data-only hostname passed its short probes. The network or venue component responsible for the stalls remains unidentified.
- Added a 20-second wall-clock handshake deadline for Binance with timer cleanup on open, close and stop. Two live stalls triggered retries at 2 and 4 seconds. The third connection synchronized, and the isolated three-venue preflight passed 19/19 polls over 20.007 seconds with clean teardown. Repeatable connectivity on the intended operator network is still the gate for another approved 30-minute run. [Diagnostic and focused test evidence](TESTING_AND_ACCEPTANCE.md#ops-02-binance-connectivity-diagnostic)

## 2026-12-19 | OPS-02 repeatability and background workflow

- Two of three preflights passed. Binance's third preflight exhausted the 60-second startup budget. Each preflight closed the isolated database and sockets. The 30-minute stage remains pending.
- Added a detached Windows launcher with a workspace launch guard, tracked worker PID, incremental JSONL, cooperative stop and a final JSON report. Validation exposed a tsx cache artifact in scratch and an early-cancellation scanner call before market discovery. Fixed both and added isolated cancellation regression coverage. [Workflow and acceptance evidence](TESTING_AND_ACCEPTANCE.md#ops-02-repeatability-and-windows-background-workflow)
- The final short worker wrote its startup-failure report and a second worker shut down on request. Both released their PIDs and isolated stores. The full suites passed 530 engine and 67 dashboard tests. The focused cancellation regression, typecheck, build and Git diff check passed on the final worktree.

## 2026-12-19 | MKT-01 market-rule refresh

- MD-01 and MD-02 satisfied the recorded prerequisites. A running engine refreshes each public venue catalogue after 60 seconds and expires retained metadata after five minutes. Confirmed missing instruments and invalid rule changes immediately block those pairs. Explicit Start still determines feed enrollment.
- Scanner diagnostics and the Markets page show rule availability. New runtime-owned cycles revalidate current rules before reserving capital. A file-backed restart remains governed by the durable lifecycle marker, and reconciliation of existing holds stays available under its existing guards.
- Automated acceptance passed 166 focused engine tests, 537 full engine tests and 68 dashboard tests. Workspace typecheck, production build and Git diff check passed.
- OPS-02 remains TESTED with extended public acceptance pending. [MKT-01 acceptance evidence](TESTING_AND_ACCEPTANCE.md#mkt-01-market-rule-refresh-acceptance)

## 2026-12-19 | MKT-02 Gate.io public spot

- Added opt-in Gate.io discovery, market rules, one shared depth connection with sequence and freshness checks, and scanner and dashboard diagnostics. Gate.io stays outside paper execution and capital allocation.
- A bounded public BTC/USDT probe confirmed snapshot and delta handling. Full acceptance passed 542 engine and 69 dashboard tests, workspace typecheck, production build and Git diff check. OPS-02 extended validation remains pending. [Acceptance evidence](TESTING_AND_ACCEPTANCE.md#mkt-02-gateio-public-spot-acceptance)

## 2026-12-19 | OPS-02 operator run preparation

- Reviewed the saved 30-minute failures and repeatability receipts. A shared feed stall ended the first run after 24m 09.6s at 94.68% freshness. The repeat had zero measured time after Binance failed to synchronize. The subsequent startup gate passed two of three preflights.
- Pinned the background soak presets to Binance's market-data-only WebSocket based on the saved advancing-depth probe. Added 2-hour and 24-hour presets to the existing runner and a dedicated dashboard proxy setting for its isolated loopback API. The runbook now includes the three-preflight command, all stage launches and timed dashboard and API evidence collection.
- Workspace typecheck, three focused engine tests, offline preset and proxy checks, four PowerShell command block parses, and Git diff check passed on the worktree based on `505ef96`. OPS-02 remains TESTED pending operator-network preflights and full staged evidence. [Verification and omissions](TESTING_AND_ACCEPTANCE.md#ops-02-operator-run-preparation) [Runbook](OPS_02_PUBLIC_SOAK.md)

## 2026-12-19 | OPS-02 30-minute RSS failure and follow-up

- Three market-data-only preflights passed on clean `7f26a97`. The subsequent BTC stage completed 1,800.002 s with 99.81% fresh polls, all four drills and clean teardown. It failed exit 1 with median RSS growth of 116.25 MiB against a 64 MiB allowance. The complete series shows a variable warm-up, step changes and long RSS plateaus with 1.50 MiB post-GC heap growth. The saved evidence cannot attribute RSS to a specific native allocator. [Failed evidence and full series summary](TESTING_AND_ACCEPTANCE.md#ops-02-rss-failure-and-follow-up)
- Removed whole-book copies and repeated Decimal parsing in depth handling and reused sorted scanner inputs. Added resource diagnostics across startup, warm-up, stale resume, regular samples and teardown. The review uses the original growth limits and preserved failed receipt.
- Fifty focused tests and engine typecheck passed on the worktree based on `7f26a97`. The bounded offline workload produced the same checksum with sampled peak RSS of 103.23 MiB versus 202.69 MiB before the changes. OPS-02 remains TESTED pending the full 30-minute repeat and the longer stages. [Next validation commands](OPS_02_PUBLIC_SOAK.md#rss-follow-up)

## 2026-12-19 | OPS-02 RSS repeat and V8 allocation profile

- The clean `8893517` BTC repeat completed 1,800.005 s at 99.88% freshness with four drills and clean teardown. Median RSS grew 73.68 MiB against 64 MiB and the runner failed. The full series showed a 117.50 MiB rise in median V8 capacity with only 2.69 MiB live heap growth. Temporary external peaks aligned with catalogue refreshes and restarts. [Saved result and sample series](TESTING_AND_ACCEPTANCE.md#ops-02-rss-repeat-and-v8-allocation-profile)
- Bounded profiles confirmed temporary allocation from unused Binance catalogue fields and rows, Decimal operand copies during book sorting, repeated depth reads and the in-process request injection shim. Compact discovery, scan-local reuse, exact sort comparisons and actual loopback HTTP reduced those allocations and preserved the fixture outputs.
- Ninety-six focused tests, engine typecheck and a 12-second fixture run passed on the worktree based on `8893517`. The soak growth gate and failed receipts remain part of acceptance. OPS-02 awaits a passing 30-minute repeat with dashboard evidence before the longer stages. [Next commands](OPS_02_PUBLIC_SOAK.md#rss-follow-up)

## 2026-12-19 | OPS-02 30-minute runner pass

- Reviewed run `a6cc1584-3c03-435c-83e4-b2eabc1cc27f` on clean `fce4177`. The runner passed 1,800.005 s with 99.88% fresh polls, all four drills and clean teardown. Recomputed growth from the 165 regular samples. RSS grew 44.68 MiB against 64 MiB, and post-GC heap grew 2.61 MiB against 32 MiB. [Review and evidence](TESTING_AND_ACCEPTANCE.md#ops-02-btc30-runner-pass-and-acceptance-review)
- Operator acceptance remains pending. The runner's direct API assertions passed. Matching dashboard captures and paired direct/proxy observations were absent from the saved evidence. Hold `btceth2h` and keep OPS-02 at TESTED until the operator evidence is accepted.

## 2026-12-19 | OPS-02 unattended dashboard evidence

- Added a separate local Vite and headless Chromium observer to every background preset. Each checkpoint saves a screenshot, UTC timestamps, rendered state and validated direct/proxy API responses. The final report preserves the measured runner verdict and records capture and teardown outcomes.
- Twenty-one focused tests, engine typecheck, the ten-checkpoint offline exercise and a detached 20-second fixture passed on the worktree based on `27cc58e`. The first offline capture failure and the earlier live receipts were preserved. OPS-02 stays TESTED and the old BTC runner pass still awaits operator evidence. [Verification](TESTING_AND_ACCEPTANCE.md#ops-02-unattended-dashboard-evidence)

## 2026-12-19 | OPS-02 observer proxy RSS follow-up

- The clean `956ed9e` run passed all ten dashboard checkpoints, four drills, 99.94% freshness and clean teardown. It failed at 74.78 MiB RSS growth against 64 MiB. The previous runner passed at 44.68 MiB with missing dashboard evidence. The full series showed 102.45 MiB physical V8 capacity growth with 3.82 MiB live heap growth in the latest run.
- Bounded A/B replay held the scanner workload, serialized bytes and output constant. Upstream keep-alive cut new connections from 466 to six and lowered post-GC V8 heap capacity. The observer now pools at most eight connections and records its own memory separately. Checkpoints and worker gates still apply in full.
- Twenty-two focused tests, workspace typecheck, the ten-checkpoint browser fixture and the detached 20-second fixture passed on the worktree based on `956ed9e`. The historical receipts and telemetry were preserved. OPS-02 remains TESTED pending an approved, fully evidenced `btc30` pass. [Run comparison and profile](TESTING_AND_ACCEPTANCE.md#ops-02-observer-rss-follow-up) [Operator commands](OPS_02_PUBLIC_SOAK.md#rss-follow-up)

## 2026-12-20 | Offline profitability and lightweight operation

- Added `paper:screen` for versioned public-book captures on two core venues. The bounded replay reuses the scanner and paired reservation math, keeps one book per venue, and summarizes UTC-hour coverage, distinct episodes, fees, depth impact and conservative one-cycle net estimates. It uses fixed inventory and leaves fills, inventory depletion and settled market P&L for the next research stage. [Operator usage](LEGACY_ARBITRAGE_REFERENCE.md#screen-captured-books-offline)
- Added an opt-in local API symbol allowlist and page-scoped dashboard polling. OPS-02 keeps all eight dashboard reads in its full polling profile and retains its acceptance sequence. Namecheap's Stellar Plus restrictions leave static assets or approved sanitized reports as the current no-spend hosting option, with the engine local. [Hosting decision](DEVELOPMENT_ROADMAP.md#production-readiness-for-a-paper-only-service)
- On the worktree based on `6bc11d2`, 53 engine and 45 dashboard focused cases passed serially. Both package typechecks and the one-frame CLI check passed. Market-driven profitability and target-host resource measurements remain pending. [Commands and evidence](TESTING_AND_ACCEPTANCE.md#offline-profitability-and-lightweight-operation)

## 2026-12-20 | Bounded BTC/USDT paper validation

- Added a dedicated 10–45 second capture CLI that reuses two production public feeds, the scanner and the guarded paper executor. It rechecks opportunities after a minimum 250 ms, carries local inventory through the window, and verifies outcome data from the reopened scratch SQLite store. No API, dashboard or OPS-02 workload runs during the capture. [Operator usage](LEGACY_ARBITRAGE_REFERENCE.md#validate-btcusdt-with-a-short-paper-capture)
- The first 30-second sample found incomplete rule normalization. After correcting Binance boolean flags and Bybit base precision and market limits, the second sample produced 101 scans, 202 valid direction estimates and zero opportunities after fees. The strongest estimate was −0.0181595148 USDT. The isolated ledger recorded no fills, fees, movements or retained holds. [Results and raw capture](TESTING_AND_ACCEPTANCE.md#bounded-btcusdt-paper-validation)
- The offline screen reproduced the capture outcome. On the worktree based on `3814af5`, 58 serial focused regressions and engine typecheck passed. A separate synthetic delayed fill settled through the guarded executor and verified fee, slippage and inventory behavior after reload. Broader market profitability and host readiness remain pending. OPS-02 retains its existing gate. [Verification](TESTING_AND_ACCEPTANCE.md#bounded-btcusdt-paper-validation)

## 2026-12-20 | PROF-02 multi-window BTC/USDT research

- Added a four-slot UTC plan, sequential capture lock, 10/15/20 USDT sizing on the shared venue grid, and chronological per-size quote and decision evidence. One isolated ledger carries inventory and risk across windows. The output distinguishes per-size distinct episodes from one guarded attempt per continuous direction episode. [Operator workflow](LEGACY_ARBITRAGE_REFERENCE.md#prof-02-multi-window-btcusdt-research)
- Added deterministic offline reporting that verifies capture hashes and preserves unrecorded or incomplete slots. On the worktree based on `10bbfb8`, 53 focused serial tests and the engine typecheck passed. The study tests used synthetic feeds and temporary paper stores. Live market measurements and OPS-02 acceptance remain pending. [Verification](TESTING_AND_ACCEPTANCE.md#prof-02-multi-window-research)

## 2026-12-20 | On-demand Windows local operation

- Added a foreground PowerShell launcher that serves the built dashboard and loopback API from one process. The integrated API waits for operator Start in both local and manual modes, and idle requests return an empty scan. The local defaults are BTC and page-scoped dashboard polling. [Operator runbook](LEGACY_ARBITRAGE_REFERENCE.md#on-demand-local-operation-on-windows)
- A checkout guard prevents simultaneous interactive API, scanner and bounded capture sessions. The launcher calls the existing guarded shutdown coordinator on operator exit. Writer ownership and interrupted-run recovery still use the existing durable store controls. A user-controlled reset and separate Start remain required after an interrupted run. [Safety invariants](SAFETY_INVARIANTS.md)
- On the worktree based on `95f544c`, 75 distinct focused engine and 30 dashboard cases passed serially. Package typechecks, PowerShell parsing, a real dashboard bundle and loopback smoke, and a forced-exit check with an isolated paper store passed. OPS-02 remains pending. [Commands and evidence](TESTING_AND_ACCEPTANCE.md#on-demand-windows-local-operation)

## 2026-12-20 | On-demand Windows operator verification

- The operator recovered the verified stale SQLite writer lock for absent PID `11068`. The dashboard started successfully, and engine **Start** and **Stop** completed with zero active and zero unresolved executions.
- Pressing **Enter** in the launcher produced `ArbiX API and paper database closed.` This confirms the reported local operator workflow. OPS-02 extended acceptance remains pending. [Current handoff](CURRENT_HANDOFF.md) · [Operator runbook](LEGACY_ARBITRAGE_REFERENCE.md#on-demand-local-operation-on-windows)

## 2026-12-20 | On-demand opportunity history

- Added interactive RUNNING scan recording and read-only Scanner history from the existing response. Distinct route episodes, first and peak estimated net, sampled duration, and scanner reason counts aggregate by UTC hour. SQLite v3 uses the existing writer for batches and retains up to 168 hours. [Operator guide](LEGACY_ARBITRAGE_REFERENCE.md#opportunity-history)
- On the worktree based on `da53e0f`, 21 distinct engine cases and 37 dashboard cases passed across focused serial runs. The two child-process writer-lock checks passed with normal permissions after the sandboxed tsx user lookup failed. Both package typechecks passed. All evidence came from fixtures, with OPS-02 extended acceptance pending. [Commands and evidence](TESTING_AND_ACCEPTANCE.md#on-demand-opportunity-history)

## 2026-12-20 | Operator-session profitability research

- Recorded the operator's decision to run whenever the PC and connection are available. PROF-02 remains an optional controlled comparison. Documented the remaining opt-in coordinator, bounded rechecks, guarded execution integration, and acceptance work. [Roadmap](DEVELOPMENT_ROADMAP.md#remaining-integration-for-automated-paper-execution)
- Added PROF-03 to ARB-05. Existing scans provide sampled time, fresh coverage, and distinct estimates. The Stop path freezes elapsed RUNNING time, reads settled USDT P&L from the durable ledger, and keeps up to 12 finalized reports. [Operator guide](LEGACY_ARBITRAGE_REFERENCE.md#session-profitability-research)
- On the worktree based on `952b04a`, 11 focused engine and seven dashboard cases passed serially. Five engine cases passed again after extending the loss and write-retry checks. Both package typechecks passed. Profitability on real books and OPS-02 acceptance remain pending. [Commands and evidence](TESTING_AND_ACCEPTANCE.md#operator-session-profitability-research)

## 2026-12-20 | PAPER-01 automated paper execution

- Added a default-off coordinator for explicitly started, file-backed paper sessions. Coalesced public-book updates reuse the scanner for discovery and one delayed recheck. Paper attempts pass through the guarded executor, with rechecked book-pair identities retained by its existing durable deduplication. [Operator guide](LEGACY_ARBITRAGE_REFERENCE.md#paper-01-automated-paper-execution)
- Stop, Emergency stop and graceful exit cancel queued work. Partial and failed leg fixtures paused automation and retained reservations across reopen. Engine Control labels the latest estimated net separately from the settled session report. [Safety invariants](SAFETY_INVARIANTS.md)
- On the worktree based on `6915a11`, 21 distinct engine and two dashboard focused regressions passed serially, along with both package typechecks. A final focused reopen check passed. Independent operating acceptance and OPS-02 remain pending. [Commands and evidence](TESTING_AND_ACCEPTANCE.md#paper-01-automated-paper-execution)

## 2026-12-21 | PAPER-02 independent Windows operating acceptance

- Passed bounded launcher acceptance on `81ef668` with controlled public-book frames, a real loopback dashboard build and isolated paper SQLite. The qualifying scan stayed diagnostic with automation disabled. Opted-in operation canceled queued work on Stop and Emergency stop, then repriced and durably settled one paper cycle in a separate session. [Acceptance matrix](TESTING_AND_ACCEPTANCE.md#paper-02-independent-windows-operating-acceptance)
- An injected sell write failure retained the committed buy and ACTIVE reservation. Interrupting the owned launcher and recovering its verified stale writer lock still left Start and reset blocked after reopen. Ordinary clean close released the SQLite writer marker and sidecars. [Safety invariants](SAFETY_INVARIANTS.md)
- Twenty-one focused engine cases and two rendered dashboard cases passed serially. Public-market admission, sustained resources, profitability and OPS-02 remain open. PAPER-01 remains default-off. [Operator procedure](LEGACY_ARBITRAGE_REFERENCE.md#paper-02-operator-check)

## 2026-12-21 | Paper Execution Monitor

- Added UI-08 before PAPER-03. The monitor reads one scoped status snapshot on the existing dashboard cadence. It presents BTC/USDT venue status, scanner diagnostics, recheck outcomes, a bounded set of paper legs and active holds, and the finalized session ledger result. [Operator guide](LEGACY_ARBITRAGE_REFERENCE.md#paper-execution-monitor)
- The coordinator retains only its latest candidate and scan observations for this view. Recheck slippage is the change in gross estimated P&L. CPU and RSS come from the API process, and SQLite status uses existing runtime evidence. [Architecture](architecture.md#api-dashboard-and-lifecycle)
- On the worktree based on `e5ae2a5`, 19 focused engine and three dashboard cases passed serially. Both package typechecks passed. PAPER-01 still defaults off and OPS-02 remains pending. [Commands and evidence](TESTING_AND_ACCEPTANCE.md#paper-execution-monitor)

## 2026-12-21 | PAPER-03 bounded public-market trial preparation

- Added an isolated Binance/Bybit BTC/USDT profile for the existing launcher, coordinator and monitor. It uses at most 40 USDT in paired allocations, a funded shared quantity, one guarded submission and a 90-second Stop deadline from explicit Start. [Operator runbook](PAPER_03_OPERATOR_RUN.md)
- Fixed startup sizing with Binance-style price bounds. Quantity and notional are checked before feeds open. Executable price bounds and ticks are checked on book levels. On the worktree based on `b2df24d`, 25 focused engine and two dashboard cases passed serially, with both package typechecks. Public feeds remained idle. Real eligibility, settlement and recovery evidence await the supervised operator trial. OPS-02 remains pending. [Preflight](TESTING_AND_ACCEPTANCE.md#paper-03-public-market-trial-preflight)

## 2026-12-21 | PAPER-03 resource-safety corrections

- Added separate dashboard preparation under the checkout lock. PAPER-03 launch and reopen verify the checkout, dashboard inputs and generated assets before opening the paper ledger. The Binance adapter cancels and awaits outstanding REST snapshots during Stop and discards late responses. The runbook uses one scoped status read for authoritative Binance and Bybit allocations.
- On the worktree based on `1c592fd`, ten focused serial tests and both package typechecks passed. Actual dashboard preparation and launch, host resource use and real-market outcomes await manual verification. No ArbiX runtime or exchange connections were started. OPS-02 remains pending. [Verification](TESTING_AND_ACCEPTANCE.md#paper-03-resource-safety-corrections)

## 2026-12-21 | First supervised PAPER-03 public trial

- Ran one operator-started trial on `aff0d57` with a fresh SQLite store, one separate dashboard build, and prebuilt-only launch and reopen. The recorded session ended after 25.211 s with one paired-fresh observation. Binance recovered from its first handshake timeout. Both priced directions were non-profitable, with zero submissions, zero settled cycles and unchanged inventory. Sampled host CPU peaked at 34.44% and available RAM stayed at or above 2.82 GiB during the session.
- The runtime confirmed Stop. A subsequent operator emergency latch prevented a graceful launcher confirmation and caused both exits to return code 1. The same ledger reopened with automation off, Start blocked by the persisted latch, and finances matching. The listener and writer marker were released and the isolated ledger was retained. Timed Stop, delayed recheck, fill and unresolved-reservation behavior were not observed. PAPER-03 acceptance and OPS-02 remain pending. [Evidence](TESTING_AND_ACCEPTANCE.md#paper-03-first-supervised-public-trial)

## 2026-12-21 | PAPER-03 post-trial investigation

- Reconstructed the early ordinary Stop from the deadline and saved samples. The exact caller is unavailable. The isolated SQLite record confirmed that an explicit operator-type emergency latch was persisted 27.867 s after the session ended. Both nonzero exits match the active-latch shutdown policy. Binance's initial handshake timeout and reconnect left one sampled paired-fresh observation 0.518 s before the recorded session end.
- No implementation defect was reproduced. Six directly relevant serial offline cases passed on `0bdf5ba`. Updated the runbook to capture manual control actions and explain the exit code and the distinction between Stop, Emergency stop and launcher Enter. All evidence hashes matched before and after the read-only inspection. PAPER-03 acceptance and OPS-02 remain pending. [Findings and commands](TESTING_AND_ACCEPTANCE.md#paper-03-post-trial-investigation)

## 2026-12-21 | Second supervised PAPER-03 public trial

- Ran the second operator-approved Start on `46a1566` with a fresh SQLite ledger and the existing verified prebuild. Both venues synchronized on the first attempt and were fresh in 41/41 RUNNING snapshots. The 90 s timer requested Stop naturally. Sampled CPU peaked at 18.09% and available RAM stayed at or above 2.63 GiB during the trial.
- No candidate qualified and the confirmed Stop recorded zero cycles and 0 USDT settled net. The same ledger reopened with automation off, no feeds and matching finances. Both launcher exits returned 0, and all 15 first-trial artifact hashes matched. Delayed rechecks, market-driven execution and unresolved exposure recovery were unobserved. PAPER-03 acceptance and OPS-02 remain pending. [Trial evidence](TESTING_AND_ACCEPTANCE.md#paper-03-second-supervised-public-trial)

## 2026-12-21 | PAPER-03 single-pair selection

- Added explicit ETH/USDT selection and a matching reference mark while preserving BTC/USDT as the default. The fixed per-launch profile enrolls one pair on Binance and Bybit, sizes from both rule catalogues, and checks current inventory and fee-inclusive allocations before opening feeds. Monitor telemetry uses the existing read-only projection.
- On the worktree based on `c16c035`, 21 engine and two dashboard cases passed serially. Both package typechecks passed. No dashboard build or public exchange request was made. ETH public eligibility and market-driven execution remain unverified. PAPER-03 execution acceptance and OPS-02 remain pending. [Verification](TESTING_AND_ACCEPTANCE.md#paper-03-single-pair-selection)

## 2026-12-21 | PAPER-03 supervised ETH/USDT public trial

- Ran one approved dashboard Start on `bd52761` with one verified dashboard build and a fresh isolated ETH ledger. At the 1555.56 USDT reference, the normalized Binance and Bybit rules selected 0.0096 ETH on their 0.0001 ETH shared grid. Both books were fresh in 39/39 RUNNING snapshots. The scanner recorded 78 non-profitable direction evaluations and zero qualifying candidates.
- The timer stopped the run at 90.001 s. Sampled CPU peaked at 30.01% and available RAM stayed at or above 2.45 GiB. Both exits returned 0. The automation-off reopen matched the flat ledger, with no fee-bearing legs or holds and 0 USDT settled P&L. All 32 prior BTC files matched, and the listener and writer marker were released. PAPER-03 execution acceptance and OPS-02 remain pending. [Trial evidence](TESTING_AND_ACCEPTANCE.md#paper-03-supervised-ethusdt-public-trial)

## 2026-12-21 | PAPER-03 Start response venue scope

- Reproduced the reported OKX response-shape error in the dashboard's decoder for both BTC and ETH. The engine already sent a two-venue PAPER-03 metadata projection before ETH selection. Full lifecycle responses now declare their configured venue scope, and the dashboard validates every required row within it. Ordinary OKX validation is preserved.
- On the worktree based on `465b13f`, five engine and six dashboard serial cases passed. Dashboard typecheck passed. Both required venue corruption fixtures blocked Start before feed creation. Existing trial files were preserved. No public run or dashboard build was performed. PAPER-03 execution acceptance and OPS-02 remain pending. [Verification](TESTING_AND_ACCEPTANCE.md#paper-03-scoped-metadata-start-response)

## 2026-12-21 | Paper Execution Monitor market economics

- Added timed Binance–Bybit directional quotes and the best funded session estimate to the existing read-only status view. The feature reuses the coordinator's scan and the capital manager's validation. Quotes are bounded in memory, with gross, signed net and both configured fees shown separately from ledger P&L.
- On the worktree based on `7bd119e`, six engine and two dashboard cases passed serially, and both package typechecks passed. The scoped status test found zero added scans or SQLite writes. No build or market trial was run. PAPER-03 execution acceptance and OPS-02 remain pending. [Verification](TESTING_AND_ACCEPTANCE.md#paper-execution-market-economics)

## 2026-12-21 | Strict read-only preview

- The closed preview ledger recorded two RUNNING sessions of 19.435 s and 73.459 s, with zero executions or reservations and a confirmed stop. The caller remained unknown. Added a startup-only preview mode that skips coordinator construction and refuses Start before market discovery or adapter creation. The shared dashboard controls display the preview state and disable Start.
- On the worktree based on `14b6493`, nine engine and four dashboard cases passed serially, and both package typechecks passed. The preview uses the existing dashboard prebuild verifier and requires its own configured ledger. No build, listener or exchange access was used. The previous evidence was preserved. PAPER-03 execution acceptance and OPS-02 remain pending. [Verification](TESTING_AND_ACCEPTANCE.md#strict-read-only-preview)

## 2026-12-21 | PAPER-03 BTC/USDT Market Economics trial

- Ran one approved bounded BTC/USDT session on clean `eaeefe2` with the verified prebuild and a fresh ledger. Binance synchronized after two handshake timeouts. Both venue books were paired-fresh in 21/45 RUNNING snapshots. All 42 sampled directional valuations reconciled. The best funded quote was a −0.0288061216 USDT estimate, and neither direction produced an eligible candidate.
- Timed Stop finalized after 90.015 s. Peak sampled CPU was 46.47%, minimum available RAM was 5.14 GiB, and there were no resource-triggered stops. The automation-off reopen matched the flat ledger with zero cycles and 0 USDT settled net. Both launcher exits were 0 and all 57 prior evidence files matched. PAPER-03 execution acceptance and OPS-02 remain pending. [Trial evidence](TESTING_AND_ACCEPTANCE.md#paper-03-btcusdt-market-economics-trial)

## 2026-12-21 | PAPER-03 ETH/USDT Market Economics trial

- Validated the public ETH rules, 0.0001 ETH shared grid and fee-inclusive funding for 0.0098 ETH before Start. The approved session on clean `ed47912` reused the verified dashboard and enrolled only Binance and Bybit ETH/USDT. Both books were fresh in 33/44 RUNNING snapshots after one Binance handshake timeout. Sixty-six sampled directional quotes reconciled, and the session best funded estimate was −0.027684412 USDT.
- Timed Stop finalized after 90.007 s. Peak sampled CPU was 38.05% and minimum available RAM was 4.45 GiB. With zero eligible candidates, the automation-off reopen matched the flat ledger and 0 USDT settled net. Both exits were 0 and all 79 prior evidence files matched. PAPER-03 execution acceptance and OPS-02 remain pending. [Trial evidence](TESTING_AND_ACCEPTANCE.md#paper-03-ethusdt-market-economics-trial)

## 2026-12-21 | Multi-exchange Phase 1

- Generalized shared lot sizing and added read-only admission before net ranking and at delayed recheck. Either direction can qualify on actual funding. The guarded executor retains reservation, fill and recovery ownership. PAPER-03 keeps its original wallet baseline and reports the theoretical bidirectional inventory at the selected and minimum legal sizes.
- On the worktree based on `983aea0`, 37 focused serial engine cases and both package typechecks passed. No feeds, public requests, build or market trial ran. Phase 2 requires approval. PAPER-03 execution acceptance and OPS-02 remain pending. [Verification and funding model](TESTING_AND_ACCEPTANCE.md#multi-exchange-phase-1-bidirectional-paper-selection)

## 2026-12-21 | Multi-exchange Phase 2

- Fixed the Binance–Bybit venue set and one BTC/USDT or ETH/USDT symbol across discovery, rule refresh, subscriptions, scanning, guarded admission and status. A successful catalogue response that omits the selected pair withdraws rules immediately. The existing monitor retains two keyed directional observations and one best funded estimate with no extra scans, status requests or SQLite writes.
- On the worktree based on `13a3b8c`, 29 focused engine and 6 dashboard cases passed serially, and both package typechecks passed. No dashboard build, application launch or exchange request ran. Phase 3 and any public trial require separate approval. PAPER-03 execution acceptance and OPS-02 remain pending. [Verification](TESTING_AND_ACCEPTANCE.md#multi-exchange-phase-2-scoped-paper-session)

## 2026-12-21 | Multi-exchange Phase 3 offline OKX

- Added fixture-only OKX enrollment, instrument-specific market-rule evidence and a versioned fee estimate. Reused the existing shared lot grid, ranking, guarded executor, and SQLite schema. Verified partial exposure and hold retention at reopen, followed by durable reconciliation. The monitor displays up to six route observations on its existing scoped read.
- On the worktree based on `07bbcb4`, 50 focused engine and 9 dashboard cases passed serially, and both packages typechecked. No launch, dashboard build, exchange request or market trial ran. Operator sessions remain limited to Binance and Bybit. Public OKX eligibility, PAPER-03 execution acceptance and OPS-02 remain pending. [Verification](TESTING_AND_ACCEPTANCE.md#multi-exchange-phase-3-offline-okx)

## 2026-12-21 | Phase 3 OKX BTC/USDT public metadata

- On `bbce5e5`, five bounded REST reads verified live BTC/USDT spot metadata, market cap units, comparable Binance and Bybit quantity rules, and a 45403.3 USDT inventory mark. The observed OKX fee group matched the public regular 0.1000% estimate. No authoritative quote minimum was established.
- Marked inventory for all six directions exceeds 40 USDT at both current targets. Retained the Binance–Bybit allocation and left OKX ineligible. No source changes, builds, tests, public feeds, automation or trades ran. PAPER-03 execution acceptance and OPS-02 remain pending. [REST evidence and funding](TESTING_AND_ACCEPTANCE.md#phase-3-okx-btcusdt-public-metadata-verification)

## 2026-12-22 | Received-asset fees and bidirectional PAPER-03

- Added the opt-in Binance–Bybit bidirectional seed and up to three funded shared sizes. The fee model rounds cumulative base buy fees and quote sell fees, and the durable context preserves the model across reopen. Partial and unmatched fixtures verified inventory, P&L and hold release through the existing executor.
- On the worktree based on `a70845b`, 32 focused engine and five dashboard cases passed serially with both typechecks. Reviewed the public fee conventions and recorded OKX evidence. OKX's separate market-order quote floor remains unverified. No build, public feed, or market trial ran. PAPER-03 execution acceptance and OPS-02 remain pending. [Verification](TESTING_AND_ACCEPTANCE.md#received-asset-fees-and-bidirectional-paper-03)

## 2026-12-22 | Windows PAPER-03 dashboard receipt publication

- Traced the previous `EPERM` to the completed bundle's directory rename after the old output moved aside. The new preparation publishes only a receipt after verifying the completed bundle. A failed publish keeps a reusable verified staging directory. The original Windows refusal could not be tied to a specific holder or ACL.
- On the worktree based on `8799c73`, seven focused serial tests and engine typecheck passed. One necessary rebuild published successfully. The verify-only command and actual bidirectional and preview loaders accepted the artifact. No listener, feed, exchange request or trial ran. [Evidence](TESTING_AND_ACCEPTANCE.md#windows-paper-03-dashboard-receipt-publication)

## 2026-12-22 | Final bidirectional BTC/USDT PAPER-03 preflight

- On `ec0d815`, five sequential public REST reads and the existing sizing code confirmed three legal, funded candidate sizes at the captured references in both Binance–Bybit directions. A fresh isolated SQLite ledger matched the proposed seed at 39.5994352818 USDT marked, with allocations of 20 USDT per venue.
- Verified and reused `build-OqESfF` without compilation. The local dashboard is STOPPED with automation idle, no adapters or exposure, and a configured 90-second window with one submission. No Start, trades, tests or typechecks ran. The trial awaits explicit operator confirmation. PAPER-03 execution acceptance and OPS-02 remain pending. [Evidence](TESTING_AND_ACCEPTANCE.md#final-bidirectional-btcusdt-paper-03-preflight)

## 2026-12-22 | Explicit Binance and Bybit spot fees

- Added opt-in standard estimates and configurable BTC/USDT and ETH/USDT fee rows with separate buy and sell maker and taker rates. The interactive API requires fee evidence before PAPER-03 Start. The existing monitor shows fee provenance, and new execution contexts store the fees used for sizing, partial fills, settlement and recovery.
- On the worktree based on `938fcaf`, 29 engine and five dashboard cases passed serially, and both packages typechecked. The published standard estimates were reviewed against official sources. No personal rates, feeds, trades, builds or trial launches were observed. The previous preflight stays archived. PAPER-03 execution acceptance and OPS-02 remain pending. [Verification](TESTING_AND_ACCEPTANCE.md#explicit-binance-and-bybit-spot-fees)

## 2026-12-22 | Binance trading terminal Phase 1

- Added product-qualified instrument IDs, a fixture portfolio projection and a separate terminal. The Positions page uses 30-row API pages and a 12-row rendered window. The selected candle chart reads through the same one-second channel. The legacy runtime and ledger retain their existing entry points.
- Added a standalone, read-only Futures risk policy evaluator for NORMAL, MEDIUM and scoped HIGH decisions. Durability and admission integration remain future work. On the worktree based on `e370f8c`, 13 engine and 16 dashboard cases passed serially. Phase 2, PAPER-03 execution acceptance and OPS-02 remain pending. [Verification](TESTING_AND_ACCEPTANCE.md#phase-1-read-only-trading-terminal)

## 2026-12-22 | Binance Spot paper Phase 2

- Added the separate Spot ledger, versioned strategy registry and guarded Binance Spot lifecycle. IOC fills commit atomically. Partial exits retain inventory and cost basis. Stops, recovery intents and the fee basis persist across reopen. Extended the existing trading terminal with ledger-backed positions, separate estimate and settlement fields, Spot controls and a saved theme.
- On the worktree based on `20e602b`, verified isolated SQLite lifecycle, strategy and UI fixtures with serial tests and sequential typechecks. The existing listener prevented refreshing the local browser preview during this task. Legacy acceptance, production deployment and Futures execution remain pending. [Phase 2 verification](TESTING_AND_ACCEPTANCE.md#phase-2-binance-spot-paper)

## 2026-12-22 | Unified trading terminal navigation

- Moved the Binance terminal into the existing dashboard shell. The shared header uses the current session's existing controls, and Settings persists the shell theme. Kept the arbitrage routes under **Legacy tools**.
- Added a dashboard-only fixture preview running on loopback port 5174. It has no runtime or upstream API connection, and rejects mutation methods. [Preview and verification](TESTING_AND_ACCEPTANCE.md#unified-trading-terminal-navigation)

## 2026-12-22 | Terminal activity, charts and product cleanup

- Added UTC-day Spot counts and fee-net exit P&L from persisted fills, bounded position details and on-demand Binance Spot and USDⓈ-M OHLCV. Futures mark data stays separate from trade candles and account values. Demo activity is excluded from ledger statistics.
- Removed the legacy product sidebar, pages, active API enrollment and standalone scanner. Kept the shared Binance book client, safety and accounting modules, historical ledgers, deterministic recovery harnesses and rollback checkpoint.
- On the worktree based on `d2e5718`, 24 engine and 7 dashboard cases passed serially. Both package typechecks passed. The refreshed fixture preview served port 5174 with automation disabled, no runtime or feeds, and writes rejected. No trading application was started and no exchange API was called. PAPER-03 execution acceptance and OPS-02 remain pending. [Acceptance evidence and commands](TESTING_AND_ACCEPTANCE.md#binance-terminal-activity-charts-and-product-cleanup)

## 2026-12-22 | Binance product documentation and terminal UI consolidation

- Refined the Home persisted activity and exposure layout, added common position summary columns and a direct page jump, and downgraded cached chart data on projection failure. Retired three manual multi-venue or non-Binance feed demos with no package, caller or operator references. The historical adapter clients and research and recovery code still have callers and remain available. The example configuration now describes the current Spot profile.
- Consolidated the Binance Spot and USDⓈ-M product requirements, evidence levels and Development/Production release plan. Moved the retired README's operational and design reference into the archive and recorded PAPER-03 and OPS-02 as historical acceptance rather than current release gates.
- On clean base `1413e7f`, nine dashboard cases and the dashboard typecheck passed. The fixture-only loopback preview verified STOPPED, automation disabled, zero adapters and rejection of mutation. No build, exchange connection, execution, deploy, commit or push. [Evidence and commands](TESTING_AND_ACCEPTANCE.md#binance-terminal-ui-consolidation)

## 2026-12-22 | Offline Binance instrument eligibility catalogue

- Added a read-only, product-qualified catalogue for Binance Spot and USDⓈ-M. Separate filter semantics, fee and liquidity evidence, freshness and resource decisions drive explicit rejection reasons. Markets supports search, filtering and 25-row pages with demo, cached and unavailable labels.
- On base `692a04a`, 16 engine and 11 dashboard cases passed with one worker at a time, and both typechecks passed. The fixture preview was verified and closed on port 5175. Existing listeners on 5173 and 5174 were preserved. Public acquisition and coverage remain unverified. No feeds, orders, database changes, build, commit or push. [Evidence and commands](TESTING_AND_ACCEPTANCE.md#offline-binance-instrument-eligibility-catalogue)

## 2026-12-22 | Central application consolidation

- Made one verified dashboard and API server on port 5173 the canonical application for both fixture preview and Spot paper. One shared page map now drives navigation and route serving. Retired the Vite fixture modes on 5174 and 5175, split development launch commands and duplicate dashboard page paths.
- On base `60fa1d4`, nine engine checks and eleven dashboard tests passed serially, alongside both typechecks. The existing 5173 launcher still owns its SQLite writer marker and the separate 5174 fixture listener remains active. Actual cutover awaits operator closure and one current verified bundle. No connector, ledger or execution behavior was changed. [Verification](TESTING_AND_ACCEPTANCE.md#central-application-consolidation) · [Operator procedure](CENTRAL_APPLICATION_RUNBOOK.md)

## 2026-12-22 | Phase 3 Binance Market Intelligence

- Added versioned ticker, OHLCV and depth features to Markets. Eight intervals, forming-bar status, UTC alignment and missing/stale data support price movement and volatility for selected instruments. Shared Spot books and bounded USDⓈ-M REST depth use separate product identities.
- On base `74c243a`, 34 engine tests and 12 dashboard tests passed serially, alongside both typechecks. The running 5173 preview retained PID 9392. No new feed, trade, build, commit or push. Public-data performance and coverage remain pending. [Evidence](TESTING_AND_ACCEPTANCE.md#phase-3-binance-market-intelligence)

## 2026-12-22 | Phase 4 Technical Indicator Foundation

- Added SMA, EMA, Wilder ATR/RSI, and rolling volume indicators on the shared closed-candle window. Reused candle cache identity across the two market products and exposed the values, warm-up status, source and expiry through the existing chart interfaces.
- On base `a2cb47f`, 39 engine and 13 dashboard cases passed serially, along with the shared, engine and dashboard typechecks. The existing preview stayed on PID 9392. Operator visual review and real-market evidence remain pending. [Verification](TESTING_AND_ACCEPTANCE.md#phase-4-technical-indicator-foundation)

## 2026-12-22 | Phase 5 Market Regime Detection

- Added an explainable closed-candle classifier with versioned thresholds, EMA slope and direction, ATR relative to price, and relative-volume confirmation. Markets shows timestamps, evidence and unavailable reasons. Optional higher-timeframe context reuses same-product cached candles and reports conflicts independently of the primary regime.
- On base `af2b495`, 27 engine and 15 dashboard tests passed serially, alongside shared-types, engine and dashboard typechecks. The port 5173 preview kept PID 9392. Browser review and real-market evidence remain pending. [Verification](TESTING_AND_ACCEPTANCE.md#phase-5-market-regime-detection)

## 2026-12-22 | Phase 6A SMC Market Structure Foundation

- Added causal swings, close-confirmed BOS and CHOCH, and provisional breaks to the selected Markets timeframe. Swing and break evidence records separate event and confirmation timestamps. Bounded reference lifetimes preserve labels as the candle window rolls. The demo now anchors its synthetic prices and volume to UTC candle slots so retained bars remain stable.
- On base `3f6a387`, 31 engine and 17 dashboard tests passed serially, alongside shared-types, engine and dashboard typechecks. Port 5173 retained PID 9392. Operator visual inspection and public-market observations remain open. Phase 6B liquidity sweeps are next. [Verification](TESTING_AND_ACCEPTANCE.md#phase-6a-smc-market-structure-foundation)

## 2026-12-22 | Phase 6B SMC Liquidity Sweep Detection

- Added upper and lower sweeps against previously confirmed swings. Closed-candle evidence includes event and confirmation times, the swept level, penetration and pivot-bounded volume. Markets plots confirmed sweeps and keeps rejected and provisional candidates visible separately.
- On base `dc4103c`, 22 engine and 18 dashboard tests passed serially, with all affected typechecks passing. No preview, feed or execution ran as part of verification. Browser review and real-market evidence remain pending. Phase 6C fair value gaps are next. [Verification](TESTING_AND_ACCEPTANCE.md#phase-6b-smc-liquidity-sweep-detection)

## 2026-12-22 | Phase 6C Complete SMC Foundation

- Finished the read-only SMC projection with order blocks, fair value gaps, equal-swing liquidity, dealing ranges, explicit zone lifecycle and optional same-product higher-timeframe context. Markets shows confirmation evidence and independently switchable chart layers.
- On base `f17eb95`, 36 engine and 19 dashboard tests passed serially, with all affected typechecks passing. Browser review, real-market calibration and strategy acceptance remain open. The next task is causal strategy evidence replay. [Verification](TESTING_AND_ACCEPTANCE.md#phase-6c-complete-smc-foundation)

## 2026-12-22 | Consolidated Task 1 Futures paper and portfolio risk

- Added a separately authorized isolated Futures paper runtime with adaptive leverage, partial IOC entries, protective exits, funding and liquidation simulation and durable recovery. Spot and Futures share aggregate admission limits and observed drawdown while retaining separate ledgers.
- Home now shows recorded equity samples, settled UTC activity and conditional intent decisions. Futures, Positions, Markets and Risk use the existing terminal data channel. No preview build or public market session ran.
- On base `10ae833`, 45 distinct focused engine cases, 10 dashboard tests and the three affected typechecks passed. Supervised market acceptance and broker-side protection remain pending. Task 2 starts with confirmation-time replay. [Verification](TESTING_AND_ACCEPTANCE.md#consolidated-task-1-binance-futures-paper-and-portfolio-risk)

## 2026-12-23 | Consolidated Task 2 Strategy intelligence, news and replay

- Added bounded research at `apps/market-engine/src/research/` with six versioned families, causal product-qualified evidence, prioritized catalogue screening, reviewed local or opt-in publisher receipts, and cancellable held-out and chronological walk-forward replay. Shared types and research UI extend Home, Markets, Strategies, News, Backtesting and Performance on the one central application.
- Wired reviewed research entry and continuation to the existing Spot and Futures runtimes. The Spot ledger records consumed setup times in schema version 3 to prevent repeat entries after restart. Both products retain Start, explicit automation, portfolio admission, durable SL/TP, separate accounting, the USD 50 ceiling and recovery. Replay and fixture outputs cannot activate a strategy.
- On base `f88fb6f`, 44 distinct engine cases and 21 dashboard cases passed serially, and shared types, engine and dashboard typechecks passed. No build, application session, exchange request or orders ran. Public-market model accuracy, publisher receipt availability and strategy profitability remain unverified. Task 3 follows under separate authorization. [Verification commands](TESTING_AND_ACCEPTANCE.md#consolidated-task-2-strategy-intelligence-news-and-replay) · [Research workspace](RESEARCH_WORKSPACE.md)

## 2026-12-23 | Consolidated Task 3 Trading sessions and execution

- Added the on-demand paper session, Fastify controls, dashboard status and optional duration and durable-entry limits. Bounded screening runs only after explicit preflight. Product runtimes keep their separate ledger and protection accounting. Stop and recovery preserve the USD 50 hard ceiling and default-off operator model.
- Added fixture-only Binance Spot OCO and Futures reduce-only algo request and reconciliation contracts and a separate durable intent journal. Unknown results and partially accepted protection retain exposure. The canonical launcher rejects live opt-in.
- On base `30d0c88`, 52 distinct engine and 12 dashboard cases and all three sequential typechecks passed. No build, public or private exchange request, application launch or real order ran. Sustained paper market acceptance, catalogue refresh, authenticated transport and live protection repair remain open. Task 4 follows under separate approval. [Verification commands](TESTING_AND_ACCEPTANCE.md#consolidated-task-3-trading-sessions-and-execution) · [Session runbook](TRADING_SESSION_RUNBOOK.md)

## 2026-12-23 | Consolidated Task 4 Release candidate

- Added a distinct demo equity/activity projection, compact Home summary, risk links and explicit conditional entry and protection levels. Chromium verified the final independent Windows package in dark and light modes and visited all routes. Read-only Start returned 409.
- Added atomic operator reload of a reviewed catalogue, mock-verified Binance signing and scoped account reconciliation, and explicit protection repair. Removed the unreferenced automatic development API watcher and its dedicated test. The prebuild and Spot runtime no longer import the archived PAPER-03 selector. The release excludes archived venue adapters and harness entry points. Source retained financial and historical evidence and rollback references at base `c0b6c18`.
- Staged and verified the immutable sibling release `0.1.0-rc.1` on base `c0b6c18`. Fifty distinct engine cases, 22 dashboard cases and all three typechecks passed. Supervised paper, private event and protection acceptance, and populated-state restore and rollback remain pending. [Verification](TESTING_AND_ACCEPTANCE.md#consolidated-task-4-release-candidate)

## 2026-12-23 | Isolated ETH/USDT shadow research

- On Development base `91ad170`, added a standalone bounded public receipt and shadow CLI, rule validation and a shared replay projection for the six existing v1 strategies. Forward fills and unresolved holdings are reproducible from saved receipts. The app and both paper ledgers stayed closed. Strategy approval and runtime admission remain unchanged.
- Acquired 480 closed Binance Spot candles and five chronological fresh-depth receipts. Historical coverage had no depth and zero fills. The ETH/USDT SMC rule produced one modeled entry, which remained open in the shadow evidence. There were zero closed shadow trades and no strategy was eligible for promotion.
- Nine focused serial cases and the market-engine typecheck passed. Stage 2 still requires reviewed positive held-out and paper evidence and a fresh execution-eligible Spot catalogue. [Evidence and commands](TESTING_AND_ACCEPTANCE.md#ethusdt-isolated-shadow-research-on-2026-12-23-local-time) · [Research runbook](RESEARCH_WORKSPACE.md#isolated-ethusdt-shadow-research)

## 2026-12-23 | Depth-backed strategy evidence and Development cleanup

- Replayed six v1 rules on 180 historical bars each for Binance ETH/USDT and BTC/USDT using the archive recorder's chronological top-five depth. The only profitable held-out scope was BTC breakout with one close. Extended the original ETH SMC shadow tape and preserved its single entry through a later modeled exit at +0.012034607657 USDT net. Stage 2 remains blocked.
- Removed the retired venue and cross-exchange runtime, route, harness, configuration and test sources from Development. Moved Binance VWAP, shared quantity rules and the original safety ceiling validation into active modules. Preserved historical migration SQL, writer recovery, financial data and the original source at `91ad170`. Removed `@arbix/exchange-interface` from the workspace manifest and lockfile.
- Passed 126 focused serial engine tests and engine and dashboard typechecks. The changed dependency lockfile invalidated the old dashboard receipt by design. No build, trading service or order ran. [Results and inventory](TESTING_AND_ACCEPTANCE.md#depth-backed-strategy-research-and-development-cleanup)

## 2026-12-23 | Multi-instrument strategy validation and Strategies preview

- On base `aa4fef2`, evaluated all six v1 strategies over two disjoint depth-backed dates per Binance Spot BTC, ETH, SOL and XRP. Recorded 22 held-out closes. One positive breakout close each for BTC, SOL and XRP remained below the ranking and approval minimums. SMC lost in each instrument's aggregate held-out results. Four new shadow tapes added 16 complete frames and no fills. The previous ETH SMC close stayed in scope as historical shadow evidence.
- Added a reproducible validation index that counts planned and completed evidence, rejects overlapping reports, separates closed net from unresolved shadow costs, and displays operator approval independently. The dashboard loads it read-only and never arms execution.
- Two engine cases, one dashboard case and both typechecks passed. Prepared and verified `build-cm0j2e` in one compilation. Guarded Stage 2 remains blocked and the Development ledgers and Production candidate remained closed. [Evidence](TESTING_AND_ACCEPTANCE.md#multi-instrument-strategy-validation)

## 2026-12-23 | Operator-controlled forward shadow sessions

- Added Start and Stop to Strategies and Backtesting in a dedicated Development profile. The default research scope is BTC, SOL and XRP with breakout displayed first and all six rules evaluated. The bounded sampler reuses Binance chart, depth and request budgets and preserves genuine recorded evidence atomically by instrument.
- Journal replay resumes open simulations across process restarts, excludes duplicate observations and clears pending entries at a new capture boundary. The independent held-out engine and trading admission continue to consume their existing evidence only.
- Nine engine and two dashboard focused serial cases plus both typechecks passed. Compiled and verified `build-1n0vCI` once after the operator closed the prior launcher. A supervised public run through the new controls remains pending. [Verification](TESTING_AND_ACCEPTANCE.md#dashboard-forward-shadow-session-verification)

## 2026-12-23 | Shadow monitoring and validation progress

- Restored the supervised BTC breakout simulation from the unchanged operator tape. Added separate shadow position panels, recorded candles with overlays, sampled valuation and continuation decisions. Archived and live-tape research counts assemble by scope, while reviewed paper progress and approval remain distinct.
- Extended operator windows to 30 minutes with expiring metadata refresh and per-observation execution bounds. Preserved manual Start and Stop, bounded resource limits and conservative gaps. The existing fresh-entry and guarded execution requirements remained in force.
- Ten engine tests, three dashboard tests and both typechecks passed. Verified the actual saved position using a listener-free API injection and compiled one verified dashboard bundle, `build-mSwpgB`. No new market session or trade ran. [Evidence](TESTING_AND_ACCEPTANCE.md#shadow-position-monitoring-and-validation-progress)

## 2026-12-23 | Individual shadow evidence review and independent holdout extension

- Reconciled 93 of 93 operator captures, seven closed simulations and three open positions without altering original tapes. Added immutable per-close review receipts and overlap-aware validation progress. No simulated close met the requirements for reviewed paper credit.
- Preserved all earlier evidence and evaluated four predeclared October windows across all six v1 strategies. No new breakout holdout closed. The fresh unsigned Binance catalogue qualified BTC and ETH under the public fee estimate for the receipt lifetime. SOL and XRP stayed research-only.
- Added reviewed-paper counts and net to the dashboard's instrument-filtered validation table, separate from simulation and operator approval. Eight focused engine tests, three dashboard tests and both package typechecks passed. No dashboard build, launcher restart or guarded order took place. Stage 2 remains blocked. [Acceptance evidence](TESTING_AND_ACCEPTANCE.md#operator-shadow-evidence-review-and-independent-holdout-extension)

## 2026-12-23 | Isolated guarded BTC Spot paper research

- Added the Development-only 20 USDT research ledger, scoped manual session, cancellable Binance catalogue preflight, paper fill receipts and detached evidence export. The current terminal labels research positions and net results. Approved admission and shadow evidence remain separate.
- Preserved all prior studies and added the predeclared September BTC window for all six strategy rules. Breakout added zero closes. SMC added one close at −0.045109931763 USDT. Prior evidence and research ledgers were left intact.
- Focused engine coverage verified admission, limits, partial fills, fees, residual accounting, reconciliation and ledger separation. Two focused dashboard control tests passed. Supervised BTC execution evidence and approved ETH Stage 2 remain pending. [Acceptance evidence](TESTING_AND_ACCEPTANCE.md#isolated-guarded-btc-spot-paper-research)

## 2026-12-23 | Guarded research Stage 1 shutdown and freshness

- Reconciled the original isolated ledger after the three-minute operator session. Verified SAFE_TO_EXIT, exit code 0, port and writer release, 20 USDT, zero fills or fees and no positions or outstanding reserves.
- Traced the diagnostic BUY label on Home and changed source presentation to suppress missing, stopped and expired levels. Three focused serial tests and both package typechecks passed. No build or session was opened. Fill evidence and approval remain pending. [Acceptance evidence](TESTING_AND_ACCEPTANCE.md#guarded-research-stage-1-reconciliation)

## 2026-12-23 | Canonical dashboard expiry browser verification

- Compiled and verified `build-U7VsVt` once. Chromium confirmed expired BUY and SELL rows lost their direction and levels, stale research rendered **Abstain**, and all eleven routes rendered with intercepted read-only fixtures. Development stayed closed and the original ledger digest matched. [Acceptance evidence](TESTING_AND_ACCEPTANCE.md#canonical-dashboard-expiry-browser-verification)

## 2026-12-23 | Extended Spot shadow research preflight

- Reused `build-U7VsVt` and the original BTC, SOL and XRP tapes. Verified the idle read-only responses display all three retained positions, six strategy families and the independent validation index. No new capture, fill or build ran. [Preflight evidence](TESTING_AND_ACCEPTANCE.md#extended-spot-shadow-research-preflight)

## 2026-12-23 | Shadow research reconciliation

- Reconciled 42 saved observations in the final 15-minute run, 11 total simulated closes and three open positions across the original tapes. Independent fill and mark arithmetic matched the corrected projection. Identified the prior 93 observations as a separate run.
- Corrected cumulative fees shown as position fees and fractional rounding drift in previously closed net. Labeled current, archived and DEMO scopes in the dashboard. Eight focused tests and both typechecks passed. No rebuild, feed or new session ran. [Acceptance evidence](TESTING_AND_ACCEPTANCE.md#shadow-research-reconciliation-audit)

## 2026-12-23 | Read-only shadow preview browser verification

- Enabled optional saved-tape display in the canonical read-only preview while capture and paper control stay disabled. One serial regression and the engine typecheck passed.
- Prepared and verified `build-nHx3mi` once. Chromium confirmed identical saved positions and corrected accounting on Strategies, Home and Positions. The original file digests matched and the preview remains idle. [Acceptance evidence](TESTING_AND_ACCEPTANCE.md#read-only-shadow-preview-browser-verification)

## 2026-12-23 | Unified trading intelligence and independent breakout comparison

- Development base `111b703` plus the existing local changes. Added `unified-decision.ts`, `global-news-registry.ts` and `news-reaction.ts`. Wired the analysis through the existing market intelligence, research workspace, terminal API, shared contracts and dashboard. Global sources use a manual News refresh or an explicit screener opt-in. Protection reviews are advisory. No financial credentials or execution changes were introduced.
- The targeted search found no local Freqtrade or other trading-bot checkout under `D:/Dream`, the repository parent or the `inspection` folder. Reviewed Freqtrade's informative timeframe, strategy and look-ahead documentation and the project license. Reused the architectural concepts with the existing ArbiX rules and data types. No reference code was imported. [Freqtrade strategy documentation](https://www.freqtrade.io/en/stable/strategy-customization/) · [Look-ahead guidance](https://www.freqtrade.io/en/stable/lookahead-analysis/) · [Freqtrade license](https://github.com/freqtrade/freqtrade/blob/develop/LICENSE)
- From `apps/market-engine`, ran `node --import tsx src/research/shadow-paper-cli.ts archive-inputs ../../tmp/unified-intelligence-20261223 BTCUSDT 2026-08-01` and `compare-breakout` as documented in the research guide. Received a bounded public depth archive and ran the predeclared chronological comparison. Each breakout version lost 0.050176253534 USDT on one held-out close. The saved BTC shadow diagnostic had two closes and +0.406077034513 USDT for both. Neither version gained approval credit. The original three tape digests matched. [Replay commands](RESEARCH_WORKSPACE.md#compare-experimental-breakout-with-the-baseline)
- Ran `node ./node_modules/typescript/bin/tsc --noEmit` from each affected app. Both passed after correcting incomplete fixture types. Ran `node ./node_modules/vitest/vitest.mjs run src/research/research.test.ts src/market/binance-market-intelligence.test.ts --maxWorkers=1 --no-file-parallelism -t 'experimental breakout|monotone|Global Crypto|publisher RSS|reviewer scope|held-out expectancy|traverses every|guarded decision|coalesces|uses two independent|bounded public USDT|causal fill|read-only research API'` in the engine, with 13 passing. Follow-up filters checked only affected market and news paths, including the new manual screen opt-in. Ran `node ./node_modules/vitest/vitest.mjs run src/pages/StrategyResearch.test.tsx --maxWorkers=1 --no-file-parallelism -t 'blank Spot|source authenticity'` in the dashboard, with two passing. In total, 14 distinct engine cases and two dashboard cases passed. No full suite or build ran.
- The public publisher check accepted the Federal Reserve, AWS and NVIDIA. SEC remained unavailable and no current scoped reaction was observed. Keep Stage 2 blocked and seek genuinely independent forward evidence. Refresh the dashboard bundle separately for the next browser review. [Acceptance evidence](TESTING_AND_ACCEPTANCE.md#unified-trading-intelligence-and-breakout-comparison)

## 2026-12-23 | Unified dashboard and operator paper policy

- Development base `e25b308`. Updated the existing terminal hook and shared shell query, centralized Home summary, added product workspaces and Settings, and exposed scoped journals and risk settings through the existing API. Policy settings and loss locks use the existing SQLite writer. The scoped cleanup found no retired routes or dependencies to remove. Retained safety checks that reject obsolete launcher configuration and preserved historical ledgers and tapes.
- From both affected apps, ran `node ./node_modules/typescript/bin/tsc --noEmit`. The engine used serial Vitest filters in `paper-operator-settings.test.ts`, `paper-session.test.ts`, `spot-paper-runtime.test.ts` and `futures-paper-runtime.test.ts` for operator policy, monthly guard, UTC closes, product receipts, explicit starts and protected recovery. The dashboard used serial filters in `TradingTerminal.test.tsx` and `StrategyResearch.test.tsx` for shared navigation, daily and combined projections, settings, mark freshness, virtualization and level expiry. Both typechecks and nine focused cases per app passed. No full suite, soak or parallel worker run.
- The canonical prepare and `--verify` commands produced `build-Gh3fTZ`. Ran `node tmp/operator-workspaces-browser.mjs` against the canonical port. All 11 routes and four screenshots verified in one read-only Chromium session. Settings writes were verified against temporary SQLite storage by the offline tests. The read-only preview has no financial writer. [Acceptance evidence](TESTING_AND_ACCEPTANCE.md#unified-dashboard-and-operator-paper-policy)

## 2026-12-23 | Binance read-only account connectivity

- Development base `3a18315`. Added opt-in local credential input, a fixed GET-only account client, the separate account routes and dashboard panels, and server-side planning allocation validation in the existing policy store. The reader checks Binance API-key permissions before any private account data request. Refreshes remain manual. Operator account data and planning amounts stay outside the guarded paper and native execution inputs. [Account workflow](BINANCE_READ_ONLY_ACCOUNT.md)
- Both apps passed `node ./node_modules/typescript/bin/tsc --noEmit`. Engine command `node ./node_modules/vitest/vitest.mjs run src/sessions/binance-read-only-account.test.ts src/sessions/binance-private-rest.test.ts src/portfolio/paper-operator-settings.test.ts --maxWorkers=1 --no-file-parallelism` passed ten cases. The separate filter `-t 'structured Spot commissions|server-owned Binance snapshots'` across the account and Spot runtime files passed two added cases. Dashboard command `node ./node_modules/vitest/vitest.mjs run src/pages/TradingTerminal.test.tsx --maxWorkers=1 --no-file-parallelism -t 'shared sidebar|revisioned paper policy|manual Binance balance|separately labeled market mark|downgrades a retained'` passed five cases.
- The PowerShell launcher parsed successfully. Tape and guarded-ledger hashes matched. The preview and prior bundle were left running. No private API request, credentials, session Start, order, build or full test suite ran. [Acceptance](TESTING_AND_ACCEPTANCE.md#binance-read-only-account-connectivity)
