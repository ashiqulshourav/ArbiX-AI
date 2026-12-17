# Current handoff

| Field | Current state |
| --- | --- |
| Date | 2026-12-17 |
| Checkout at acceptance | ACC-01 working tree based on `41e5876` · Add project governance and safety docs |
| Last completed task | ACC-01 · Independent final capital safety and persistence integration acceptance. All eleven audit items have a disposition. |
| Latest results | 512 engine tests and 61 dashboard tests passed. The 368 focused engine tests are included in the 512. Typecheck, production build and Git diff checks passed. |
| Operational scope | Public spot data and paper accounting. The USD 50 hard maximum and any lower protected startup ceiling apply. |
| Next task | OPS-01 · Graceful shutdown and emergency control verification. |

[Project master](PROJECT_MASTER.md) · [Safety and ACC-01 dispositions](SAFETY_INVARIANTS.md#independent-capital-acceptance) · [Roadmap](DEVELOPMENT_ROADMAP.md) · [Tests and commands](TESTING_AND_ACCEPTANCE.md)

## Next task · OPS-01

Verify the existing graceful stop end to end across the process signal handler, runtime, adapter shutdown, status API, and dashboard. Then define the proposed paper emergency action with the operator. Obtain explicit approval for its behavior before implementing it.

1. Trace how Stop and process signals reject new admission, drain paired cycles, stop exchange adapters and close SQLite. Start with the [runtime](../apps/market-engine/src/runtime/market-engine-runtime.ts), [tracker](../apps/market-engine/src/runtime/execution-tracker.ts), [signal handler](../apps/market-engine/src/api/server-shutdown.ts), [API](../apps/market-engine/src/api/app.ts), and [dashboard shell](../apps/dashboard/src/components/shell.tsx).
2. Build on the covered pending, partial and unknown exposure cases. Test combined late reconciliation, adapter timeout or failure, repeated stop requests, exit status and file-backed restart. Verify the failed stop response preserves exposure and permits safe reconciliation when hydration and persistence are healthy.
3. Present the operator with the emergency action's proposed trigger, admission effect, treatment of existing paper cycles, visible status, and requirements for restart or reset. Do not add or activate a separate emergency action before its semantics are approved.
4. Reuse the [runtime](../apps/market-engine/src/runtime/market-engine-runtime.test.ts), [API signal](../apps/market-engine/src/api/server-shutdown.test.ts), [executor](../apps/market-engine/src/portfolio/paper-trade-executor.test.ts), and [dashboard shell](../apps/dashboard/src/components/shell.test.tsx) fixtures and run the [acceptance checks](TESTING_AND_ACCEPTANCE.md#commands).

## Acceptance and limits

- Show that stop rejects new cycles before their first mutation, reports unresolved exposure through status and exit behavior, and keeps those holds across restart. Verify that terminal resolves still release durable capital once.
- There are no open ACC-01 audit items. Repriced operations beyond the held bound stay blocked and retain exposure. Legacy reservations that cannot fit the corrected bound require operator review. A separate emergency control and extended paper soak remain open.
- Use temporary SQLite fixtures and preserve the application database. Keep paper-only scope, independent wallets, and the hard capital ceiling. Exchange credentials, private exchange calls, live trading, and money movement remain outside scope. Preserve audit files and unrelated changes. Commit or push only with explicit authorization.
