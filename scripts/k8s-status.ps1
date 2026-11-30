<#
.SYNOPSIS
  Show what is running in the local MindOS Kubernetes stack.

.DESCRIPTION
  Answers the three questions you actually have after a deploy: is it up,
  which image is it running, and if something is unhealthy, why.

.EXAMPLE
  ./scripts/k8s-status.ps1
#>
[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'lib\k8s-common.ps1')

try {
  if (-not (Test-NamespaceExists)) {
    Write-Warn2 "Namespace '$script:Namespace' does not exist. Nothing is deployed yet."
    Write-Info 'Deploy with:  ./scripts/build-and-deploy.ps1'
    exit 0
  }

  Write-Step 'Deployments'
  kubectl get deployments -n $script:Namespace `
    -o 'custom-columns=NAME:.metadata.name,READY:.status.readyReplicas,DESIRED:.spec.replicas,IMAGE:.spec.template.spec.containers[0].image,AGE:.metadata.creationTimestamp'

  Write-Step 'Pods'
  kubectl get pods -n $script:Namespace -o wide

  Write-Step 'Services'
  kubectl get svc -n $script:Namespace

  # Any pod that is not Running/Succeeded gets its events printed, so an
  # ImagePullBackOff or a failing probe is visible without a second command.
  Write-Step 'Health'
  $unhealthy = kubectl get pods -n $script:Namespace `
    -o 'jsonpath={range .items[?(@.status.phase!="Running")]}{.metadata.name}{"\n"}{end}' 2>$null

  $notReady = kubectl get pods -n $script:Namespace `
    -o 'jsonpath={range .items[*]}{.metadata.name}{" "}{.status.containerStatuses[*].ready}{"\n"}{end}' 2>$null |
    Where-Object { $_ -match 'false' }

  if ([string]::IsNullOrWhiteSpace($unhealthy) -and -not $notReady) {
    Write-Ok 'All pods are running and passing their readiness probes'
  }
  else {
    Write-Warn2 'Some pods are not ready:'
    if ($unhealthy) { $unhealthy -split "`n" | Where-Object { $_ } | ForEach-Object { Write-Host "      $_" } }
    if ($notReady) { $notReady | ForEach-Object { Write-Host "      $_" } }
    Write-Host "`n[recent events]" -ForegroundColor Yellow
    kubectl get events -n $script:Namespace --sort-by='.lastTimestamp' | Select-Object -Last 15
  }

  Write-Step 'Open in your browser'
  foreach ($key in $script:AppUrls.Keys) {
    Write-Host ("    {0,-5} {1}" -f $key, $script:AppUrls[$key]) -ForegroundColor Green
  }
}
catch {
  Write-Fail $_.Exception.Message
  exit 1
}
