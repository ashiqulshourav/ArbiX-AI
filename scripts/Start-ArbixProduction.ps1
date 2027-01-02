param([switch]$Preview, [switch]$Verify, [switch]$Backup, [switch]$ContinuousGuardedResearch, [switch]$ExpandedGuardedResearch, [switch]$CohortGuardedResearch,
    [switch]$RecoverWriterLocks, [switch]$FastEntryResearch, [switch]$PatternShadowResearch,
    [switch]$ExperimentalPaper, [ValidateSet('0.75','1.0','1.25')][string]$RewardRisk = '1.25',
    [ValidateSet('Structural','ATR','ATR-Signal','ATR-Trail')][string]$ExitModel,
    [hashtable]$StrategyExits = @{})

$ErrorActionPreference = 'Stop'
$profiles = @($ContinuousGuardedResearch, $ExpandedGuardedResearch, $CohortGuardedResearch, $PatternShadowResearch, $ExperimentalPaper) | Where-Object { $_ }
if (@($profiles).Count -gt 1 -or ($profiles -and ($Preview -or $Verify))) {
    throw 'Select one research profile separately from Preview or Verify.'
}
if ($RecoverWriterLocks -and ($Preview -or $Verify -or $Backup)) {
    throw 'Writer-lock recovery is a separate maintenance command.'
}
if ($FastEntryResearch -and (-not $CohortGuardedResearch -or $Backup -or $RecoverWriterLocks)) {
    throw 'Fast entry requires a Cohort Guarded Research launch.'
}
if ($PatternShadowResearch -and ($Backup -or $RecoverWriterLocks)) { throw 'Pattern shadow uses its own evidence directory.' }
if ($PSBoundParameters.ContainsKey('RewardRisk') -and -not $ExperimentalPaper) { throw 'RewardRisk is experimental paper only.' }
$exitSuffix = ''
if ($ExitModel -or $PSBoundParameters.ContainsKey('StrategyExits')) {
    if (-not $ExperimentalPaper -or -not $ExitModel) { throw 'Exit overrides require ExperimentalPaper and ExitModel.' }
    $slots = @('breakout','mean-reversion','smc','momentum','trend-following')
    $codes = @{Structural='s';ATR='a';'ATR-Signal'='i';'ATR-Trail'='t'}
    $models = @{}
    foreach ($key in $StrategyExits.Keys) {
        if ($key -notin $slots -or $StrategyExits[$key] -isnot [string] -or
            -not $codes.ContainsKey($StrategyExits[$key]) -or $models.ContainsKey($key)) { throw 'Invalid experimental strategy or exit model.' }
        $models[$key] = $StrategyExits[$key]
    }
    $exitSuffix = '-'
    foreach ($slot in $slots) {
        $selected = if ($models.ContainsKey($slot)) { $models[$slot] } else { $ExitModel }
        $exitSuffix += $codes[$selected]
    }
}
$node = Get-Command node -CommandType Application -ErrorAction Stop
$command = if ($Verify) { '--verify' }
    elseif ($ExperimentalPaper) {
        $action = if ($Backup) { 'backup-' } elseif ($RecoverWriterLocks) { 'recover-' } else { '' }
        "--" + $action + "experimental-paper-$RewardRisk$exitSuffix"
    }
    elseif ($PatternShadowResearch) { '--pattern-shadow-research' }
    elseif ($CohortGuardedResearch -and $RecoverWriterLocks) { '--recover-cohort-guarded-research' }
    elseif ($CohortGuardedResearch -and $Backup) { '--backup-cohort-guarded-research' }
    elseif ($FastEntryResearch) { '--cohort-guarded-fast-research' }
    elseif ($CohortGuardedResearch) { '--cohort-guarded-research' }
    elseif ($ExpandedGuardedResearch -and $RecoverWriterLocks) { '--recover-expanded-guarded-research' }
    elseif ($ContinuousGuardedResearch -and $RecoverWriterLocks) { '--recover-continuous-guarded-research' }
    elseif ($RecoverWriterLocks) { '--recover-paper' }
    elseif ($ExpandedGuardedResearch -and $Backup) { '--backup-expanded-guarded-research' }
    elseif ($ExpandedGuardedResearch) { '--expanded-guarded-research' }
    elseif ($ContinuousGuardedResearch -and $Backup) { '--backup-continuous-guarded-research' }
    elseif ($ContinuousGuardedResearch) { '--continuous-guarded-research' }
    elseif ($Backup) { '--backup' }
    elseif ($Preview) { '--preview' }
    else { '--run' }
Push-Location -LiteralPath $PSScriptRoot
try {
    & $node.Source (Join-Path $PSScriptRoot 'production.mjs') $command
    exit $LASTEXITCODE
} finally {
    Pop-Location
}
