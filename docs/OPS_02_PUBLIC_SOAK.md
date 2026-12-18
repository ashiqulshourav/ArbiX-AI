# OPS-02 public spot soak

Run from the repository root. The deterministic acceptance suite uses priced fixtures, simulated fills and temporary SQLite files. This procedure measures the real public Binance, Bybit and OKX spot feeds using a separate temporary store with an empty wallet and a USD 30 startup ceiling. The scanner runs as a read-only diagnostic. Each selected base asset must have a USDT market on all three venues.

## Operator procedure

Approve the stage duration, quoted markets, polling load and fault scenarios before starting it. Run stages in order and review the evidence before increasing duration or market count. The commands below are proposals for foreground sessions. The runner starts the measured duration after first three-venue synchronization, with up to 60 seconds to synchronize after discovery and time for final teardown.

```powershell
$opsDir = Join-Path ([IO.Path]::GetTempPath()) ('arbix-ops02-evidence-' + [guid]::NewGuid())
New-Item -ItemType Directory -Path $opsDir
$opsArgs = 'node','--unhandled-rejections=strict','--expose-gc','--import','tsx','src/ops/public-feed-soak.ts'
pnpm --filter @arbix/market-engine exec @opsArgs --help
```

### Unattended Windows run

Run from the workspace root. Use `start short` for a 20-second smoke test. Use `start btc30` after all three short preflights and the acceptance checks pass, with current approval for the 30-minute run. The latter uses BTC/USDT, one poll per second, the four existing drills, and 20-second observation windows. Each worker binds an ephemeral loopback API port and creates a new isolated database. The launcher returns the run ID, worker PID and output directory.

```powershell
$background = 'src/ops/public-feed-background.ts'
pnpm --filter @arbix/market-engine exec node --import tsx $background start short
$runId = '<runId returned by start>'
pnpm --filter @arbix/market-engine exec node --import tsx $background status $runId
pnpm --filter @arbix/market-engine exec node --import tsx $background report $runId
pnpm --filter @arbix/market-engine exec node --import tsx $background stop $runId
```

`status` shows recent telemetry and the soak API address. The worker writes `events.jsonl`, `stdout.log`, `stderr.log` and the final `report.json` under `tmp/ops-02-background/<runId>/`. `stop` requests cooperative teardown. Check the final report for `status: cancelled`, `cleanShutdown: true`, and an empty scratch directory. Cancellation during the emergency drill retains the durable latch through cleanup. The workspace launch guard rejects a second background run. An abandoned guard requires positive verification that its recorded worker is absent and its isolated store is closed before archival.

Treat the final report as the runner verdict. Dashboard comparison requires observation through a separate dashboard proxy aimed at the isolated API shown by `status`. A missing report or a missing dashboard observation leaves operational acceptance pending.

Run only the approved stage. The measured stage presets poll the eight local API resources once per second and record memory and active resources every ten seconds. Binance and OKX use one WebSocket per market, while Bybit multiplexes the selected markets on one socket.

| Stage | Symbols | Expected public sockets | Purpose |
| --- | --- | --- | --- |
| 30 minutes | BTC | 3 | Establish venue access, complete the four fault drills and capture the first resource baseline. |
| 2 hours | BTC, ETH | 5 | Check recovery and sustained observability with two subscribed markets per venue. |
| 24 hours | BTC, ETH, SOL | 7 | Measure long-duration stability and natural reconnects at the proposed market load. |

```powershell
$opsDrills = 'stale,socket-drop,graceful,emergency'
```

### 30-minute stage

```powershell
pnpm --filter @arbix/market-engine exec @opsArgs --duration-s 1800 --symbols BTC --poll-ms 1000 --sample-ms 10000 --warmup-s 60 --scenarios $opsDrills --port 3001 --view-s 20 --out (Join-Path $opsDir '30m.jsonl')
```

### 2-hour stage

```powershell
pnpm --filter @arbix/market-engine exec @opsArgs --duration-s 7200 --symbols BTC,ETH --poll-ms 1000 --sample-ms 10000 --warmup-s 60 --scenarios $opsDrills --port 3001 --view-s 20 --out (Join-Path $opsDir '2h.jsonl')
```

### 24-hour stage

```powershell
pnpm --filter @arbix/market-engine exec @opsArgs --duration-s 86400 --symbols BTC,ETH,SOL --poll-ms 1000 --sample-ms 10000 --warmup-s 60 --scenarios $opsDrills --port 3001 --view-s 20 --out (Join-Path $opsDir '24h.jsonl')
```

Reserve loopback port 3001 for the soak API before using the dashboard. If the normal API needs that port, choose a separate loopback port and observe it through a dedicated dashboard proxy with an isolated cache. In a second terminal run `pnpm dev:dashboard` and open the URL Vite prints. Use the dashboard for observation while the runner operates the controls. A 20-second observation window allows at least one normal dashboard poll during the stale, stopped, latched and reset states. Capture the UTC time and corresponding API status alongside the dashboard evidence. The runner also supports API injection alone by omitting `--port` and `--view-s`. Use a new output filename for each run.

The drills pause incoming public sockets to make books stale, terminate the sockets and wait for adapter reconnects, perform graceful stop and start, and perform emergency stop, verify the Start denial, reset and start again. Sequence gaps and sequence reset correctness are independently exercised with controlled input in the deterministic adapter suite. Ctrl+C or an unplanned outage reaching the 60-second deadline ends a run and triggers teardown. An interrupted or incomplete result needs a fresh run for acceptance.

## Acceptance for each stage

| Check | Required evidence |
| --- | --- |
| Accounting and capital | Deterministic regression results show zero unexplained balance, ledger or P&L drift, zero cap violations, zero duplicate effects, zero latch admissions and zero lost or prematurely released holds. The public run ends with empty wallet, execution, reservation and risk accounting tables, zero active exposure and an acknowledged stop. |
| Process health | Exit code 0, a final `result` record with `passed: true`, zero unexpected crashes and zero `unhandled-error` records. Keep stdout and stderr for adapter incidents. An absent result or unexpected exit fails the stage. |
| Feed stability | All three venue books per market synchronize initially and after every drill within 60 seconds. At least 99% of regular polls have valid books no older than 2 seconds for every selected venue and market. Planned drill windows are excluded from that fraction and recorded individually. Explain every unplanned outage and confirm each resolves within 60 seconds. |
| Staleness and teardown | Paused books produce stale scanner rejections and zero candidates. Returned opportunities always use connected, valid books within the 2-second scanner limit. Stop removes all books, closes all tracked sockets and returns active TCP, TLS, DNS and timer resources to their process baseline. |
| Growth | Compare medians of the first five fresh-feed samples after warm-up and the last five fresh-feed samples. The allowed positive increase is the greater of 32 MiB or 10% for post-GC heap and 64 MiB or 15% for RSS. The floors allow for JavaScript and native allocation granularity, TLS, SQLite and allocator reuse. The percentage allowances account for larger baselines as market count grows. Socket count must match the configured load. Final timer and listener counts must stay within the warm baseline. Review the JSONL time series for sustained growth within the tolerance. |
| Operator view | The dashboard and API agree on running and stopped state, unavailable or stale feeds, a durable latch, reset eligibility and recovered feeds. The scanner and engine retain `executionReady: false`. Dashboard book health uses its 3-second display threshold, while scanner eligibility uses 2 seconds. |

Keep the JSONL file, console logs, exit code, exact command, Git SHA and dirty state, Node and OS versions, workload parameters, UTC timestamps and dashboard observations. Review the `first-fresh`, `drill-pass`, `feed-recovery-timeout` if present, `resource-comparison`, `teardown` and `result` records together. Record any deviation and append the decision to the [development log](DEVELOPMENT_LOG.md). Once every agreed stage passes, update the registry and handoff for MKT-01. [Current acceptance evidence](TESTING_AND_ACCEPTANCE.md)

The first approved 30-minute attempt ended on a shared connectivity stall. Review its [evidence and repeat gate](TESTING_AND_ACCEPTANCE.md#ops-02-30-minute-btc-attempt) before increasing duration.

## Short connectivity preflight

The 30-minute repeat failed at Binance startup. The bounded follow-up reproduced intermittent TLS stalls on `stream.binance.com` on both supported ports. When the WebSocket opened, the adapter synchronized and applied advancing depth updates. The Binance adapter now terminates a stalled handshake after 20 seconds so its existing reconnect can run. [Repeat evidence](TESTING_AND_ACCEPTANCE.md#ops-02-30-minute-btc-repeat) [Connectivity evidence](TESTING_AND_ACCEPTANCE.md#ops-02-binance-connectivity-diagnostic)

Run this foreground command on the operator-approved network intended for the soak. It uses API injection and a fresh temporary SQLite store. Repeat from a fresh process and output file to verify reproducible startup. Check the logs for Binance synchronization, `first-fresh` within 60 seconds, `result` with all polls healthy, and clean `teardown`. Any repeated TLS stall warrants a check of outbound TCP/TLS to `stream.binance.com:9443` on that connection before another measured attempt. Share the UTC timestamps, destination IPs and TLS stage with the network operator to compare against egress or inspection logs.

```powershell
$preflightOut = Join-Path ([IO.Path]::GetTempPath()) ('arbix-btc-preflight-' + [guid]::NewGuid() + '.jsonl')
pnpm --filter @arbix/market-engine exec node --unhandled-rejections=strict --expose-gc --import tsx src/ops/public-feed-soak.ts --duration-s 20 --symbols BTC --poll-ms 1000 --sample-ms 1000 --warmup-s 2 --scenarios none --out $preflightOut
```
