# OPS-02 public spot soak

**Historical operator procedure.** This soak applies to the archived cross-exchange build and its dashboard observer. Extended OPS-02 acceptance remained pending and is superseded as a gate for the current Binance-only product. Keep the measured results and rollback checkpoint. Reproduction requires separate approval and a version-compatible checkout, observer and isolated state. [Current roadmap](DEVELOPMENT_ROADMAP.md#binance-product-roadmap)

Run these Windows PowerShell commands from the repository root with the workspace dependencies installed. The existing runner uses real public Binance, Bybit and OKX USDT spot feeds, a fresh SQLite store, an empty wallet, a USD 30 paper startup ceiling and a loopback API. The scanner produces diagnostics with `executionReady: false`. Financial and restart acceptance uses the completed deterministic harness. [Recorded evidence](TESTING_AND_ACCEPTANCE.md#ops-02-regression-evidence)

The background presets use Binance's market-data-only WebSocket at `data-stream.binance.vision:443`. The same adapter previously synchronized and advanced depth on this route during the saved diagnostic. Preflights and measured stages use that route with the adapter's public REST snapshots, subscriptions and reconnect logic. [Connectivity evidence](TESTING_AND_ACCEPTANCE.md#ops-02-binance-connectivity-diagnostic)

## Short connectivity preflight

On the intended operator network, pass three consecutive fresh-process checks before the 30-minute run. Each measures 20 seconds after three-venue synchronization. This loop stops at the first failed check and retains the evidence of every attempt. Use the same approved network for the measured stages.

```powershell
function Invoke-Ops02 {
    pnpm --filter @arbix/market-engine exec node --import tsx src/ops/public-feed-background.ts @args
}

for ($attempt = 1; $attempt -le 3; $attempt++) {
    $run = Invoke-Ops02 start short | Out-String | ConvertFrom-Json
    if ($LASTEXITCODE -ne 0 -or !$run.runId) { throw "Preflight $attempt failed to launch" }
    $deadline = (Get-Date).AddMinutes(3)
    do {
        Start-Sleep -Seconds 3
        $report = Invoke-Ops02 status $run.runId | Out-String | ConvertFrom-Json
        if ($LASTEXITCODE -ne 0) { throw "Status failed for $($run.runId)" }
        if ((Get-Date) -ge $deadline) { throw "Check or stop preflight $($run.runId) before retrying" }
    } while ($report.status -eq 'in progress')
    if ($report.status -ne 'passed' -or $report.exitCode -ne 0 -or
        !$report.cleanShutdown -or $report.dashboardEvidence.status -ne 'passed' -or
        !$report.firstFresh -or $report.firstFresh.recoveryMs -gt 60000 -or
        !$report.result.passed -or $report.result.measuredMs -lt 20000 -or $report.result.polls -lt 1 -or
        $report.result.healthy -ne $report.result.polls -or $report.unexpectedErrors.Count -ne 0) {
        throw "Preflight $attempt failed. Review tmp/ops-02-background/$($run.runId)"
    }
    $report | Select-Object runId, status, firstFresh
}
```

If preflight fails, review `events.jsonl`, `stderr.log` and `report.json`. Give the network operator the UTC failure times and affected endpoint. Start a new set of three on an operator-approved connection once public feed access is stable.

## RSS follow-up

The market-data-only route passed three consecutive short preflights. The earlier BTC runner passed at 44.68 MiB RSS growth and has no same-run dashboard evidence. The latest BTC run passed all ten dashboard checkpoints and failed at 74.78 MiB RSS growth against its 64 MiB limit. The observer now reuses upstream loopback connections. A 30-minute repeat must pass both gates before starting the 2-hour stage. [Saved preflights](TESTING_AND_ACCEPTANCE.md#ops-02-rss-failure-and-follow-up) [Latest run and profile](TESTING_AND_ACCEPTANCE.md#ops-02-observer-rss-follow-up)

Run the short preset first on the intended connection. Repeat the three-preflight sequence if the connection changes or the short check fails. After a passing short and operator approval, launch the 30-minute repeat using the commands under [Unattended Windows run](#unattended-windows-run).

```powershell
function Invoke-Ops02 {
    pnpm --filter @arbix/market-engine exec node --import tsx src/ops/public-feed-background.ts @args
}

$smoke = Invoke-Ops02 start short | Out-String | ConvertFrom-Json
if ($LASTEXITCODE -ne 0 -or !$smoke.runId) { throw 'Short run failed to launch' }
Invoke-Ops02 status $smoke.runId
# When status is final
Invoke-Ops02 report $smoke.runId
Get-Content -LiteralPath (Join-Path $smoke.directory 'events.jsonl') -TotalCount 1
```

Confirm a passed report, `dashboardEvidence.status: "passed"`, every regular poll fresh and clean teardown. The start record shows `apiTransport: "loopback-http"`. Review the dashboard artifacts, entire resource series and first/last memory comparison for each approved measured stage. Keep the failed receipts alongside the accepted evidence.

To compare Windows working sets and private bytes with the runner's RSS and V8 counters, start this read-only monitor in a separate PowerShell terminal during the 30-minute run. It creates a separate file beside the runner logs. `browserRoot` identifies the launched Chromium process. Browser renderers use additional processes. The engine samples in `events.jsonl` determine the growth verdict.

```powershell
$soakRunId = Read-Host 'Soak run ID'
$soakDir = Join-Path 'tmp/ops-02-background' $soakRunId
$soakRun = Get-Content -LiteralPath (Join-Path $soakDir 'run.json') -Raw | ConvertFrom-Json
$soakOutput = Join-Path $soakDir ('process-memory-' + [DateTime]::UtcNow.ToString('yyyyMMddTHHmmssfffZ') + '.jsonl')
$soakObservations = Join-Path $soakDir 'dashboard/observations.jsonl'
$soakPids = @{ engine = $soakRun.pid }
New-Item -ItemType File -Path $soakOutput -ErrorAction Stop | Out-Null
while (!(Test-Path -LiteralPath (Join-Path $soakDir 'report.json'))) {
    if (!(Get-Process -Id $soakRun.pid -ErrorAction SilentlyContinue)) { break }
    if (!$soakPids.observer -and (Test-Path -LiteralPath $soakObservations)) {
        $soakReady = Get-Content -LiteralPath $soakObservations -TotalCount 1 | ConvertFrom-Json -ErrorAction SilentlyContinue
        if ($soakReady.kind -eq 'observer-ready' -and $soakReady.observerPid) {
            $soakPids.observer = $soakReady.observerPid
            $soakPids.browserRoot = $soakReady.browserPid
        }
    }
    foreach ($soakRole in $soakPids.Keys) {
        $soakProcess = Get-Process -Id $soakPids[$soakRole] -ErrorAction SilentlyContinue
        if (!$soakProcess) { continue }
        [pscustomobject]@{
            at = [DateTime]::UtcNow.ToString('o')
            role = $soakRole
            pid = $soakProcess.Id
            workingSetBytes = $soakProcess.WorkingSet64
            privateBytes = $soakProcess.PrivateMemorySize64
            handles = $soakProcess.HandleCount
        } | ConvertTo-Json -Compress | Add-Content -LiteralPath $soakOutput -Encoding utf8
    }
    Start-Sleep -Seconds 10
}
```

## Unattended Windows run

Use the same PowerShell session with `Invoke-Ops02` defined. Start one approved stage at a time, review its full evidence, then approve the next duration and market load. Each worker binds an ephemeral loopback API port and runs independently of the launching terminal. Install a local Chrome, Edge or Chromium browser. The launcher finds a browser in standard install locations, or you can set `$env:ARBIX_SOAK_BROWSER` to the executable's absolute path before launch. Measured time starts after dashboard setup and feed synchronization. Allow extra wall time for setup and teardown.

| Stage | Start command | USDT base assets | Expected sockets |
| --- | --- | --- | ---: |
| 30 minutes | `Invoke-Ops02 start btc30` | BTC | 3 |
| 2 hours | `Invoke-Ops02 start btceth2h` | BTC, ETH | 5 |
| 24 hours | `Invoke-Ops02 start btcethsol24h` | BTC, ETH, SOL | 7 |

```powershell
$run = Invoke-Ops02 start btc30 | Out-String | ConvertFrom-Json
if ($LASTEXITCODE -ne 0 -or !$run.runId) { throw 'Check the launcher output before retrying' }
$run
Invoke-Ops02 status $run.runId
# After completion
Invoke-Ops02 report $run.runId
# To cancel a running stage
# Invoke-Ops02 stop $run.runId
```

Use the corresponding start command for each later stage. The worker writes `run.json` (including Git SHA, working tree, Node and OS versions and exact runner arguments), `events.jsonl`, `stdout.log`, `stderr.log` and the final `report.json` under `tmp/ops-02-background/<runId>/`. To resume monitoring from another terminal, define `Invoke-Ops02` there and pass the saved run ID to `status` or `report`.

The runner polls eight local API resources once per second and samples memory and active resources every ten seconds. With a listener it sends and parses the same JSON over real loopback HTTP, with the client and server inside the measured process. It pauses incoming sockets to make books stale, terminates the sockets and waits for reconnects, gracefully stops and starts, and performs an emergency stop with a denied Start, reset and separate Start. The drills start at approximately the following offsets from `first-fresh`, in order. The first drill waits for five fresh baseline samples, and ongoing unplanned outages delay drills until recovery. Use the `drill-start` events as the record of actual timing.

| Stage | Stale | Socket drop | Graceful stop | Emergency stop |
| --- | --- | --- | --- | --- |
| 30 minutes | 00:01:50 | 00:08:40 | 00:15:30 | 00:22:20 |
| 2 hours | 00:01:50 | 00:31:10 | 01:00:30 | 01:29:50 |
| 24 hours | 00:01:50 | 06:01:10 | 12:00:30 | 17:59:50 |

`stop` requests cooperative teardown. A clean cancellation reports `status: cancelled`, `cleanShutdown: true` and empty scratch. Cancellation while the emergency latch is active keeps it durable through cleanup. The workspace launch guard rejects a second background run. Archive an abandoned guard only after positively verifying that its worker is absent and its isolated store is closed. An interrupted stage requires a fresh run for acceptance.

### Dashboard and API evidence

Every background preset starts a separate Vite proxy on an ephemeral loopback port and a headless browser with a fresh profile. The read-only proxy pools up to eight upstream API connections. The observer opens Order Books and uses its ordinary refresh control. The runner owns lifecycle controls. The short preset captures running and final stopped states. Each extended preset also captures stale books, each drill recovery, graceful stop with unavailable books, emergency latch and reset eligibility, and reset while stopped.

Review the files under `tmp/ops-02-background/<runId>/dashboard/`.

- `observations.jsonl` records the checkpoint request and capture times in UTC, paired direct and proxied `/status`, `/orderbooks` and `/arbitrage` responses, rendered engine and book states, and validation results. The ready record includes the observer and browser PIDs. The ready and capture records include Node observer memory separately from the worker's samples.
- Checkpoint PNGs show the rendered state. A failed checkpoint may include a diagnostic PNG and its last observed response and view.
- `observer.log` and `teardown.json` record startup diagnostics and browser, proxy and scratch cleanup. `status` shows the latest dashboard checkpoint. The final report records `runnerStatus`, `dashboardEvidence` and the overall verdict. A capture failure or unconfirmed teardown makes the overall run fail even when the measured harness passes. Keep failed records.

Review the actual rendered states and paired responses alongside the independent feed and resource verdict. For a direct CLI run, pass `--port 0 --dashboard-evidence <new-directory>` to collect the same evidence. Use the existing 20-second observation windows when running the four drills.

## Acceptance for each stage

| Check | Required evidence |
| --- | --- |
| Duration and process health | Full measured duration, four `drill-pass` events, final `report.json` with `status: passed`, exit code 0 and a final `result.passed: true`. Zero unexpected crashes or `unhandled-error` records. |
| Feed stability | All selected venue books synchronize within 60 seconds initially and after each drill. At least 99% of regular polls have valid books no older than two seconds across all selected venues and markets. Planned drill windows are excluded from that fraction. Explain unplanned outages and confirm each recovers within 60 seconds. |
| Staleness and teardown | Paused books produce stale scanner rejections and zero candidates. Returned opportunities use connected and valid books within two seconds. Acknowledged Stop removes all books and tracked sockets. TCP, TLS, DNS and timer resources return to the process baseline, the writer closes and scratch is empty. |
| Growth | Compare medians of the first and last five fresh samples after warm-up. The allowable increase is the greater of 32 MiB or 10% for post-GC heap and 64 MiB or 15% for RSS. Final socket counts match the stage and listener and timer counts stay within the warm baseline. Review the sample series for sustained growth. |
| Operator view | Matched dashboard and API evidence for the observed states and healthy recovery. The scanner and engine retain `executionReady: false`. Dashboard book health uses a three-second display threshold, while scanner eligibility uses two seconds. |
| Accounting and capital | Reuse deterministic evidence of zero unexplained balance, ledger or P&L drift, cap violations, duplicate effects, latch admissions, or lost or prematurely released holds. The public run has zero financial writes and zero active exposure under the USD 30 startup ceiling. |

Review `first-fresh`, all `drill-pass` events, any `feed-recovery-timeout`, `resource-comparison`, `teardown` and `result` together with the dashboard evidence. For memory analysis, compare the raw `warmup-sample` and `stale-before-resume` records with the post-GC regular samples. Compare RSS, physical V8 heap, external and ArrayBuffer bytes, WebSocket queues and SQLite sidecars across phases. Use the sampled venue metadata timestamps to see when catalogues refreshed. ArrayBuffer bytes are included in external memory. Treat unavailable receive counters as unknown. Use only the first and last five fresh regular samples for the growth verdict.

A missing final report, incomplete duration or missing dashboard evidence leaves the stage pending. The review needs browser captures and matching direct and proxied API responses from the same measured stage. Record the verdict and deviations in the [development log](DEVELOPMENT_LOG.md) and update OPS-02 in the registry and handoff as evidence changes. Mark OPS-02 VERIFIED after all required stages pass.
