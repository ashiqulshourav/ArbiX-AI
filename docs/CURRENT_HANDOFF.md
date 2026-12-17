# Current handoff

| Field | Current state |
| --- | --- |
| Date | 2026-12-17 |
| Checkout at acceptance | OPS-02 startup follow-up on `6797e3c` · Add OPS-02 paper soak and restart coverage |
| Startup incident | The application lock named absent PID 2264. The old API held no database connection. A scratch copy showed no durable operator latch or execution rows. |
| Recovery and regression | Recovered the stale application marker with matching SQLite, WAL and SHM checksums. Verified Windows hot reload, Ctrl+C, repeated starts, durable emergency reset and lock release. |
| Latest automated acceptance | 527 engine and 67 dashboard tests passed. Focused subsets were 54 and 26. Workspace typecheck, production build and Git diff check passed. |
| Public development check | Binance, Bybit and OKX connected after explicit Start. The short development snapshot had 42 registered books and 34 fresh across the venues. |
| Extended public validation | Awaiting operator approval of duration and load. OPS-02 remains IMPLEMENTED / TESTED. |

[Startup evidence](TESTING_AND_ACCEPTANCE.md#ops-02-development-startup-evidence) · [Operator recovery](../README.md#recover-a-stale-local-writer-lock) · [Operational safety](SAFETY_INVARIANTS.md#writer-ownership)

The restored API serves port 3001 and the dashboard's Vite proxy. Use **Start** on the stopped engine to connect public feeds. When restarting the API, stop the current owner first. For a genuinely stale marker, use the explicit local recovery command. If the reopened state has a durable latch, reconcile any held cycles, wait for reset eligibility, reset, then Start separately.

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
