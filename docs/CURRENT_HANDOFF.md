# Current handoff

| Field | Current state |
| --- | --- |
| Date | 2026-12-17 |
| Checkout at acceptance | OPS-02 worktree based on `0f81166` · Add paper emergency stop safeguards |
| Harness implementation | Completed. Reusable deterministic financial and child-process restart suite, adapter and dashboard checks, and public spot soak CLI. |
| Deterministic acceptance | Passed. 523 engine and 66 dashboard tests, including focused subsets of 146 engine and 31 dashboard tests. Workspace typecheck, production build and Git diff check passed. |
| Short public validation | Passed. 20 seconds measured on Binance, Bybit and OKX BTC/USDT feeds, with 19 of 19 fresh polls and clean teardown. |
| Extended public validation | Awaiting operator approval of duration and load. OPS-02 remains IMPLEMENTED / TESTED. |
| Next action | Approve and run the 30-minute BTC stage. Review its evidence before starting the 2-hour and 24-hour stages. |

[Project master](PROJECT_MASTER.md) · [Operational safety](SAFETY_INVARIANTS.md#interrupted-paper-executions) · [Roadmap](DEVELOPMENT_ROADMAP.md) · [Measured results](TESTING_AND_ACCEPTANCE.md#ops-02-regression-evidence)

## Next operator session

Once the 30-minute stage is approved, run from the repository root. Keep the dashboard pointed at this isolated loopback API during observation.

```powershell
$opsDir = Join-Path ([IO.Path]::GetTempPath()) ('arbix-ops02-evidence-' + [guid]::NewGuid())
New-Item -ItemType Directory -Path $opsDir
pnpm --filter @arbix/market-engine exec node --unhandled-rejections=strict --expose-gc --import tsx src/ops/public-feed-soak.ts --duration-s 1800 --symbols BTC --poll-ms 1000 --sample-ms 10000 --warmup-s 60 --scenarios stale,socket-drop,graceful,emergency --port 3001 --view-s 20 --out (Join-Path $opsDir '30m.jsonl')
```

Retain the JSONL, console logs, exit code, SHA and dirty state, platform, exact command and UTC-stamped dashboard checks. Review freshness, recovery durations, resource growth, incident records and finance snapshots against the acceptance table before advancing. The [operator procedure](OPS_02_PUBLIC_SOAK.md) contains the 2-hour and 24-hour commands and evidence thresholds. After all agreed OPS-02 stages pass, resume with MKT-01, starting with venue metadata refresh intervals and last-known-good expiry policy. [MKT-01 roadmap](DEVELOPMENT_ROADMAP.md#current-gate-and-near-term-sequence)

## Operational decisions and limits

- Use only isolated paper stores. The USD 50 hard maximum and lower protected startup ceilings apply.
- An emergency latch or interrupted armed run requires safe in-process reconciliation where applicable, reset, then a separate Start. Recovering an interrupted cycle keeps its venue holds until durable settlement. A failed latch write retains restart protection when a prior file-backed armed marker exists.
- Preserve unrelated workspace changes and audit files. Credentials, exchange account access, live execution, and money movement require separate authorization. Commit or push only with explicit authorization.
