param([string]$NodePath, [string]$RecoveryCli, [string]$SpotPath, [string]$FuturesPath)

$ErrorActionPreference = 'Stop'
$paths = @($SpotPath, $FuturesPath) | Where-Object { Test-Path -LiteralPath ($_ + '.writer.lock') }
if (-not $paths) {
    Write-Output 'No writer lock is present for this profile.'
    exit 0
}

$guards = @()
try {
    foreach ($db in @($SpotPath, $FuturesPath)) {
        if ((Test-Path -LiteralPath ($db + '.writer.lock')) -and -not (Test-Path -LiteralPath $db -PathType Leaf)) {
            throw 'A writer marker exists without its application database. Resolve the profile manually.'
        }
        foreach ($suffix in '', '-wal', '-shm') {
            $path = $db + $suffix
            if (Test-Path -LiteralPath $path) {
                try { $guards += [IO.File]::Open($path, [IO.FileMode]::Open, [IO.FileAccess]::Read, [IO.FileShare]::Read) }
                catch { throw 'Could not deny write access to the profile database files. Preserve the writers and close the owning application.' }
            }
        }
    }
    & $NodePath $RecoveryCli '--standalone-local' @paths
    exit $LASTEXITCODE
} finally {
    foreach ($guard in $guards) { $guard.Dispose() }
}
