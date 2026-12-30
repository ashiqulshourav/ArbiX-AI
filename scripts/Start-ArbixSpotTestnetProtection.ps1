param([ValidateSet('Plan','Execute','Reconcile','Inspect')][string]$Mode = 'Plan')

$ErrorActionPreference = 'Stop'
$blocked = @('ARBIX_PRODUCTION_STATE', 'ARBIX_CONTINUOUS_RESEARCH_DIR', 'ARBIX_SPOT_PAPER', 'ARBIX_FUTURES_PAPER',
    'ARBIX_BINANCE_ACCOUNT_READ_ONLY', 'ARBIX_BINANCE_READ_ONLY_API_KEY', 'ARBIX_BINANCE_READ_ONLY_API_SECRET', 'ARBIX_LIVE_TRADING')
foreach ($name in $blocked) {
    $value = [Environment]::GetEnvironmentVariable($name, 'Process')
    if ($value -and $value -ne '0') { throw 'Use a new PowerShell without any ArbiX paper, Production or account profile.' }
}

function Set-TestnetInput([string]$Name, [string]$Prompt) {
    $value = Read-Host -Prompt $Prompt -AsSecureString
    $pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($value)
    try { [Environment]::SetEnvironmentVariable($Name, [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer), 'Process') }
    finally {
        [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer)
        $value.Dispose()
    }
}

$root = Split-Path -Parent $PSScriptRoot
$stateHome = [Environment]::GetFolderPath('LocalApplicationData')
$node = Get-Command node -CommandType Application -ErrorAction Stop
$previousLive = $env:ARBIX_LIVE_TRADING
Push-Location -LiteralPath (Join-Path (Join-Path $root 'apps') 'market-engine')
try {
    $env:ARBIX_LIVE_TRADING = '0'
    Set-TestnetInput 'ARBIX_SPOT_TESTNET_KEY' 'Dedicated Spot TESTNET HMAC API key (masked)'
    Set-TestnetInput 'ARBIX_SPOT_TESTNET_SECRET' 'Dedicated Spot TESTNET HMAC secret (masked)'
    & $node.Source --import tsx 'src/sessions/run-spot-testnet-protection.ts' $Mode $stateHome
    if ($LASTEXITCODE -ne 0) { throw "Spot Testnet command exited $LASTEXITCODE. Preserve the journal and use Reconcile if an order outcome is unresolved." }
} finally {
    Remove-Item Env:ARBIX_SPOT_TESTNET_KEY, Env:ARBIX_SPOT_TESTNET_SECRET -ErrorAction SilentlyContinue
    $env:ARBIX_LIVE_TRADING = $previousLive
    Pop-Location
}
