param([switch]$Preview, [switch]$BinanceAccountReadOnly, [string[]]$FuturesTermsOnly)

$ErrorActionPreference = 'Stop'
$repository = Split-Path -Parent $PSScriptRoot
$engine = Join-Path $repository 'apps/market-engine'
$entry = Join-Path $engine 'src/api/server.ts'
$node = Get-Command node -CommandType Application -ErrorAction Stop

if ($FuturesTermsOnly) {
    if (-not $BinanceAccountReadOnly -or $FuturesTermsOnly.Count -gt 3 -or
        @($FuturesTermsOnly | Where-Object { $_ -cnotmatch '^[A-Z0-9]{1,24}USDT$' }).Count -ne 0) {
        throw 'Use -BinanceAccountReadOnly with one to three uppercase USDT symbols for -FuturesTermsOnly.'
    }
    $entry = Join-Path $engine 'src/sessions/futures-terms-read-cli.ts'
}

if ($BinanceAccountReadOnly -and ($Preview -or $env:ARBIX_READ_ONLY_PREVIEW -eq '1')) {
    throw 'Use a normal Development launcher for Binance account review.'
}
if ($BinanceAccountReadOnly -and ($env:ARBIX_SPOT_PAPER_AUTOMATION -eq '1' -or $env:ARBIX_FUTURES_PAPER_AUTOMATION -eq '1')) {
    throw 'Set both paper automation flags to 0 before Binance account review.'
}

function Set-LocalAccountCredential([string]$Name, [string]$Prompt) {
    $inputValue = Read-Host -Prompt $Prompt -AsSecureString
    $pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($inputValue)
    try {
        [Environment]::SetEnvironmentVariable($Name, [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer), 'Process')
    } finally {
        [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer)
        $inputValue.Dispose()
    }
}

Push-Location -LiteralPath $engine
try {
    if ($BinanceAccountReadOnly) {
        $env:ARBIX_BINANCE_ACCOUNT_READ_ONLY = '1'
        Set-LocalAccountCredential 'ARBIX_BINANCE_READ_ONLY_API_KEY' 'Local read-only Binance API key (masked)'
        Set-LocalAccountCredential 'ARBIX_BINANCE_READ_ONLY_API_SECRET' 'Local read-only Binance HMAC secret (masked)'
    }
    # Keep Node in this terminal so the operator controls the process lifetime.
    $launchArguments = @('--import', 'tsx', $entry)
    if ($Preview) { $launchArguments += '--preview' }
    if ($FuturesTermsOnly) { $launchArguments += $FuturesTermsOnly }
    if ($FuturesTermsOnly) {
        # Emit the bounded receipts after restoring the caller's output directory.
        $receipts = & $node.Source @launchArguments
    } else {
        & $node.Source @launchArguments
    }
    $resultCode = $LASTEXITCODE
} finally {
    if ($BinanceAccountReadOnly) {
        Remove-Item Env:ARBIX_BINANCE_ACCOUNT_READ_ONLY, Env:ARBIX_BINANCE_READ_ONLY_API_KEY, Env:ARBIX_BINANCE_READ_ONLY_API_SECRET -ErrorAction SilentlyContinue
    }
    Pop-Location
}
if ($FuturesTermsOnly) { $receipts }
exit $resultCode
