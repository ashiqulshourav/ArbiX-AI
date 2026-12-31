param([switch]$Preview, [switch]$Verify, [switch]$Backup, [switch]$ContinuousGuardedResearch, [switch]$ExpandedGuardedResearch)

$ErrorActionPreference = 'Stop'
if (($ContinuousGuardedResearch -or $ExpandedGuardedResearch) -and ($Preview -or $Verify) -or ($ContinuousGuardedResearch -and $ExpandedGuardedResearch)) {
    throw 'Select Continuous Guarded Research separately from Preview or Verify.'
}
$node = Get-Command node -CommandType Application -ErrorAction Stop
$command = if ($Verify) { '--verify' }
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
