<#
.SYNOPSIS
  Stop the local MindOS Kubernetes stack.

.DESCRIPTION
  By default this stops the four application Deployments and leaves Postgres,
  Redis and the database volume alone, so the next deploy comes back with your
  data intact. That is what you want at the end of a working day.

.PARAMETER IncludeData
  Also stop Postgres and Redis. The PersistentVolumeClaim survives, so the
  database contents are still there on the next start.

.PARAMETER All
  Delete the whole mindos-local namespace, INCLUDING the PersistentVolumeClaim.
  This permanently destroys the local database contents. Requires -Force to run
  without a prompt.

.PARAMETER Force
  Skip the confirmation prompt for -All.

.EXAMPLE
  ./scripts/k8s-down.ps1
  Stop the apps, keep the data.

.EXAMPLE
  ./scripts/k8s-down.ps1 -All
  Full reset, after confirming.
#>
[CmdletBinding()]
param(
  [switch]$IncludeData,
  [switch]$All,
  [switch]$Force
)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'lib\k8s-common.ps1')

try {
  if (-not (Test-NamespaceExists)) {
    Write-Info "Namespace '$script:Namespace' does not exist — nothing to stop."
    exit 0
  }

  if ($All) {
    Write-Warn2 "This deletes the namespace '$script:Namespace' and the Postgres volume with it."
    Write-Warn2 'Everything in the local database will be permanently lost.'

    if (-not $Force) {
      $answer = Read-Host "Type the word DELETE to confirm"
      if ($answer -ne 'DELETE') {
        Write-Info 'Cancelled. Nothing was deleted.'
        exit 0
      }
    }

    Write-Step 'Deleting namespace mindos-local'
    kubectl delete namespace $script:Namespace --wait=true
    if ($LASTEXITCODE -ne 0) { throw 'Failed to delete the namespace.' }
    Write-Ok 'Namespace deleted. The next deploy starts from an empty database.'
    exit 0
  }

  $targets = @('api', 'web', 'ai', 'worker')
  if ($IncludeData) { $targets += @('postgres', 'redis') }

  # Scaled to zero rather than deleted: the Deployment objects stay, so the
  # next `build-and-deploy` is an update rather than a fresh create, and
  # `kubectl get deployments` still shows you what exists.
  Write-Step 'Scaling down'
  foreach ($name in $targets) {
    kubectl scale "deployment/$name" -n $script:Namespace --replicas=0 2>&1 | Out-Null
    if ($LASTEXITCODE -eq 0) { Write-Ok "$name stopped" }
    else { Write-Info "$name not found (skipped)" }
  }

  if (-not $IncludeData) {
    Write-Info 'Postgres and Redis are still running. Add -IncludeData to stop them too.'
  }
  Write-Host "`nStart again with:  ./scripts/build-and-deploy.ps1" -ForegroundColor DarkGray
}
catch {
  Write-Fail $_.Exception.Message
  exit 1
}
