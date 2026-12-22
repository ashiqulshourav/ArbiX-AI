param([switch]$Preview)

$ErrorActionPreference = 'Stop'
$repository = Split-Path -Parent $PSScriptRoot
$engine = Join-Path $repository 'apps/market-engine'
$entry = Join-Path $engine 'src/api/server.ts'
$node = Get-Command node -CommandType Application -ErrorAction Stop

Push-Location -LiteralPath $engine
try {
    # Keep Node in this terminal so the operator controls the process lifetime.
    $launchArguments = @('--import', 'tsx', $entry)
    if ($Preview) { $launchArguments += '--preview' }
    & $node.Source @launchArguments
    exit $LASTEXITCODE
} finally {
    Pop-Location
}
