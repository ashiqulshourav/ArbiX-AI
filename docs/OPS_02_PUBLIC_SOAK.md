# OPS-02 public spot soak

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
        !$report.cleanShutdown -or !$report.firstFresh -or $report.firstFresh.recoveryMs -gt 60000 -or
        !$report.result.passed -or $report.result.measuredMs -lt 20000 -or $report.result.polls -lt 1 -or
        $report.result.healthy -ne $report.result.polls -or $report.unexpectedErrors.Count -ne 0) {
        throw "Preflight $attempt failed. Review tmp/ops-02-background/$($run.runId)"
    }
    $report | Select-Object runId, status, firstFresh
}
```

If preflight fails, review `events.jsonl`, `stderr.log` and `report.json`. Give the network operator the UTC failure times and affected endpoint. Start a new set of three on an operator-approved connection once public feed access is stable.

## RSS follow-up

The market-data-only route passed three consecutive short preflights. The latest 30-minute BTC runner passed at 44.68 MiB RSS growth. The 2-hour stage awaits acceptance of matching dashboard and paired API evidence from that 30-minute run. [Saved preflights](TESTING_AND_ACCEPTANCE.md#ops-02-rss-failure-and-follow-up) [Latest review](TESTING_AND_ACCEPTANCE.md#ops-02-btc30-runner-pass-and-acceptance-review)

For a future telemetry check on the same intended connection, use the short preset. Repeat the three-preflight sequence if the connection changes or the short check fails.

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

Confirm a passed report, every regular poll fresh, clean teardown and `version: 3` with `apiTransport: "loopback-http"` in the start record. For each approved measured stage, capture dashboard observations and review the entire series and first/last memory comparison. Keep the failed receipts alongside the accepted evidence.

To compare Windows private bytes with the runner's RSS and V8 counters, start this read-only monitor in a separate PowerShell terminal during the 30-minute run. It creates a new file beside the runner logs.

```powershell
$soakRunId = Read-Host 'Soak run ID'
$soakDir = Join-Path 'tmp/ops-02-background' $soakRunId
$soakRun = Get-Content -LiteralPath (Join-Path $soakDir 'run.json') -Raw | ConvertFrom-Json
$soakOutput = Join-Path $soakDir ('process-memory-' + [DateTime]::UtcNow.ToString('yyyyMMddTHHmmssfffZ') + '.jsonl')
New-Item -ItemType File -Path $soakOutput -ErrorAction Stop | Out-Null
while (!(Test-Path -LiteralPath (Join-Path $soakDir 'report.json'))) {
    $soakProcess = Get-Process -Id $soakRun.pid -ErrorAction SilentlyContinue
    if (!$soakProcess) { break }
    [pscustomobject]@{
        at = [DateTime]::UtcNow.ToString('o')
        pid = $soakRun.pid
        workingSetBytes = $soakProcess.WorkingSet64
        privateBytes = $soakProcess.PrivateMemorySize64
        handles = $soakProcess.HandleCount
    } | ConvertTo-Json -Compress | Add-Content -LiteralPath $soakOutput -Encoding utf8
    Start-Sleep -Seconds 10
}
```

## Unattended Windows run

Use the same PowerShell session with `Invoke-Ops02` defined. Start one approved stage at a time, review its full evidence, then approve the next duration and market load. Each worker binds an ephemeral loopback API port and runs independently of the launching terminal. Measured time starts after all selected books synchronize. Allow extra wall time for discovery, synchronization and teardown.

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

While the stage is running, open a second terminal at the repository root. Use the recorded run ID to route the dedicated dashboard to the isolated API. If the API address has yet to appear, rerun the status lookup. Open `http://127.0.0.1:31868` after Vite starts. Close that Vite session after the stage and use the next run's address for the next observation.

```powershell
$runId = Read-Host 'Soak run ID'
$state = pnpm --filter @arbix/market-engine exec node --import tsx src/ops/public-feed-background.ts status $runId |
    Out-String | ConvertFrom-Json
if ($state.status -ne 'in progress' -or $state.api -notmatch '^http://127\.0\.0\.1:\d+$') {
    throw 'The isolated API address is unavailable. Check status again.'
}
$env:ARBIX_SOAK_API_PORT = ([uri]$state.api).Port.ToString()
$env:VITE_API_BASE_URL = '/api'
pnpm --filter @arbix/dashboard exec vite --host 127.0.0.1 --port 31868 --strictPort
```

Observe the dashboard while the runner operates controls. Capture matching UTC timestamps, screenshots and API responses for running and fresh, stale, stopped and unavailable, emergency latched with reset eligibility, reset and stopped, and recovered and fresh. The runner holds the stale, stopped, latched and reset views long enough for one normal dashboard poll. In another shell, save paired direct and proxied reads during each observed state. Save the screenshots in the run directory.

```powershell
$runId = Read-Host 'Soak run ID'
$state = pnpm --filter @arbix/market-engine exec node --import tsx src/ops/public-feed-background.ts status $runId |
    Out-String | ConvertFrom-Json
if ($state.status -ne 'in progress' -or $state.api -notmatch '^http://127\.0\.0\.1:\d+$') {
    throw 'The isolated API address is unavailable. Check status again.'
}
$stamp = [DateTime]::UtcNow.ToString('yyyyMMddTHHmmssfffZ')
@{
    utc = [DateTime]::UtcNow.ToString('o')
    api = Invoke-RestMethod "$($state.api)/status"
    dashboardProxy = Invoke-RestMethod 'http://127.0.0.1:31868/api/status'
} | ConvertTo-Json -Depth 20 | Set-Content -Encoding utf8 "tmp/ops-02-background/$runId/observation-$stamp.json"
```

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
