# Current handoff

| Field | Current state |
| --- | --- |
| Date | 2026-12-17 |
| Checkout at acceptance | OPS-01 working tree based on `7074698` · Harden durable capital and execution safety |
| Last completed task | OPS-01 · Graceful shutdown, emergency stop, timeout escalation, restart and safe reset across runtime, API and dashboard |
| Latest results | 520 engine tests and 65 dashboard tests passed, including focused subsets of 348 engine and 24 dashboard tests. Workspace typecheck, production build and Git diff checks passed. |
| Operational scope | Public spot data and paper accounting. The USD 50 hard maximum and lower protected startup ceilings apply. |
| Next task | OPS-02 · Extended paper operation and restart acceptance |

[Project master](PROJECT_MASTER.md) · [Operational safety](SAFETY_INVARIANTS.md#emergency-control-guarantees) · [Roadmap](DEVELOPMENT_ROADMAP.md) · [Tests and commands](TESTING_AND_ACCEPTANCE.md)

## Next task · OPS-02

Plan and run the first extended paper-only soak on an isolated data directory. Agree on run duration and expected public market-data load before scheduling the session. Use deterministic fixtures for financial workloads, or invoke the existing in-process paper executor from a controlled harness. The scanner remains diagnostic.

1. Record a starting snapshot of wallet, ledger, risk events, cycle/recovery states, capital configuration, reservations, and the paper runtime control marker. Retain version and fixture provenance for replay.
2. Exercise clean and interrupted restarts, repeated stop and emergency reset, trade and recovery retries, allocation changes, feed reconnects, and write failures with isolated fault injection. Cover clean and unresolved cases, fees, and attempts to start or execute while latched. Keep database files and backups outside the application state location.
3. Verify exact inventory and ledger continuity, unique identities, cap enforcement, retention and single release of holds, and honest diagnostics. Compare the final persisted state and reopened runtime across cycles. Treat unexplained drift, acknowledgement failures or false readiness as acceptance blockers.
4. Use the existing [runtime fixtures](../apps/market-engine/src/runtime/market-engine-runtime.test.ts), [executor fixtures](../apps/market-engine/src/portfolio/paper-trade-executor.test.ts), [persistence tests](../apps/market-engine/src/persistence/execution-persistence-repository.test.ts) and [adapter teardown tests](../apps/market-engine/src/adapters/orderbook-adapter-shutdown.test.ts). Record the soak commands, duration, workload, incident evidence and full regression results.

## Operational decisions and limits

- Emergency stop blocks new execution immediately and preserves existing reservations. A file-backed latch or interrupted armed run requires a safe reset, then a separate Start. Safe reconciliation of held cycles is in process. No HTTP reconciliation action is exposed.
- A failed latch write is reported. The prior armed marker protects an admitted run on file-backed restart. A memory-only run or a failed write without a durable marker cannot confirm restart protection.
- Keep the application database untouched during development and testing. Preserve all ACC-01 protections, unrelated work and audit files. Exchange credentials, private exchange calls, live trades and money movement require separate authorization. Commit or push only with explicit authorization.
