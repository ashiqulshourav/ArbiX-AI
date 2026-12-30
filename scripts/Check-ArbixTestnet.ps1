param([Parameter(Mandatory)][ValidateSet('Spot','UsdM')][string]$Product)

$ErrorActionPreference = 'Stop'
$repository = Split-Path -Parent $PSScriptRoot
$engine = Join-Path $repository 'apps\market-engine'
$productId = $Product.ToLowerInvariant()
$blocked = @('ARBIX_PRODUCTION_STATE', 'ARBIX_CONTINUOUS_RESEARCH_DIR', 'ARBIX_SPOT_PAPER', 'ARBIX_FUTURES_PAPER', 'ARBIX_BINANCE_ACCOUNT_READ_ONLY')
foreach ($name in $blocked) {
    $value = [Environment]::GetEnvironmentVariable($name, 'Process')
    if ($value -and $value -ne '0') { throw 'Open a dedicated PowerShell with no ArbiX account or paper profile before proceeding.' }
}
if ($env:ARBIX_LIVE_TRADING -and $env:ARBIX_LIVE_TRADING -ne '0') { throw 'Live trading must remain locked.' }

function Set-MaskedInput([string]$Name, [string]$Prompt) {
    $value = Read-Host -Prompt $Prompt -AsSecureString
    $pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($value)
    try { [Environment]::SetEnvironmentVariable($Name, [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer), 'Process') }
    finally {
        [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer)
        $value.Dispose()
    }
}

$operatorState = Join-Path (Join-Path $env:LOCALAPPDATA 'ArbiX-Testnet') $productId
$evidence = Join-Path $operatorState 'receipts'
[void](New-Item -ItemType Directory -Path $evidence -Force)
$previousLive = $env:ARBIX_LIVE_TRADING
$node = Get-Command node -CommandType Application -ErrorAction Stop
Push-Location -LiteralPath $engine
try {
    $env:ARBIX_LIVE_TRADING = '0'
    Set-MaskedInput 'ARBIX_TESTNET_INVENTORY_API_KEY' "$Product TESTNET HMAC API key (masked)"
    Set-MaskedInput 'ARBIX_TESTNET_INVENTORY_SECRET' "$Product TESTNET HMAC secret (masked)"
    $result = & $node.Source --import tsx 'src/sessions/check-binance-testnet.ts' $productId 2>$null
    if ($LASTEXITCODE -ne 0) {
        try { $failure = ($result -join [Environment]::NewLine) | ConvertFrom-Json -ErrorAction Stop }
        catch { $failure = $null }
        $paths = if ($Product -eq 'Spot') { @('/api/v3/account', '/api/v3/openOrders') }
            else { @('/fapi/v3/account', '/fapi/v3/positionRisk', '/fapi/v1/openOrders', '/fapi/v1/openAlgoOrders', '/fapi/v1/multiAssetsMargin') }
        $endpoint = if ($failure.endpoint -in $paths) { $failure.endpoint } else { 'none' }
        $stage = if ($failure.stage -in @('configuration', 'credentials', 'timestamp', 'request', 'http', 'response', 'inventory')) { $failure.stage } else { 'launcher' }
        $category = if ($failure.category -in @('scope', 'credentials', 'clock', 'connectivity', 'timeout', 'authentication', 'permission',
                'key-ip-or-permission', 'rate-limit', 'parsing', 'missing-quote-balance', 'exchange', 'unexpected')) { $failure.category } else { 'unexpected' }
        $httpStatus = if ($failure.httpStatus -is [int] -and $failure.httpStatus -ge 100 -and $failure.httpStatus -le 599) { $failure.httpStatus } else { 'none' }
        $binanceCode = if ($failure.binanceCode -is [int] -and $failure.binanceCode -ge -99999 -and $failure.binanceCode -le -1000) { $failure.binanceCode } else { 'none' }
        throw "$Product Testnet inventory failed. endpoint=$endpoint stage=$stage category=$category httpStatus=$httpStatus binanceCode=$binanceCode. No acceptance receipt was saved."
    }
    $stamp = [DateTime]::UtcNow.ToString('yyyyMMddTHHmmssfffZ')
    $file = Join-Path $evidence "inventory-$stamp.json"
    [void](New-Item -Path $file -ItemType File -Value ($result -join [Environment]::NewLine))
    $result
} finally {
    Remove-Item Env:ARBIX_TESTNET_INVENTORY_API_KEY, Env:ARBIX_TESTNET_INVENTORY_SECRET -ErrorAction SilentlyContinue
    $env:ARBIX_LIVE_TRADING = $previousLive
    Pop-Location
}
