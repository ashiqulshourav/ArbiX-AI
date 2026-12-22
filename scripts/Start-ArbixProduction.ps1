param([switch]$Preview, [switch]$Verify, [switch]$Backup)

$ErrorActionPreference = 'Stop'
$node = Get-Command node -CommandType Application -ErrorAction Stop
$command = if ($Verify) { '--verify' } elseif ($Backup) { '--backup' } elseif ($Preview) { '--preview' } else { '--run' }
Push-Location -LiteralPath $PSScriptRoot
try {
    & $node.Source (Join-Path $PSScriptRoot 'production.mjs') $command
    exit $LASTEXITCODE
} finally {
    Pop-Location
}
