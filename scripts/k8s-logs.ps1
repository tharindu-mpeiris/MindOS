<#
.SYNOPSIS
  Tail logs from the local MindOS Kubernetes stack.

.PARAMETER App
  Which component: api, web, ai, worker, postgres, redis, or all (default).

.PARAMETER Follow
  Stream new lines as they arrive. Ctrl+C to stop.

.PARAMETER Tail
  How many existing lines to show first. Default 100.

.PARAMETER Previous
  Show the log of the PREVIOUS container instead of the current one. This is
  the one to reach for when a pod is in CrashLoopBackOff — the crash is in the
  dead container's log, not the one that just started.

.EXAMPLE
  ./scripts/k8s-logs.ps1 -App api -Follow

.EXAMPLE
  ./scripts/k8s-logs.ps1 -App worker -Previous
#>
[CmdletBinding()]
param(
  [ValidateSet('api', 'web', 'ai', 'worker', 'postgres', 'redis', 'all')]
  [string]$App = 'all',

  [switch]$Follow,
  [int]$Tail = 100,
  [switch]$Previous
)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'lib\k8s-common.ps1')

try {
  if (-not (Test-NamespaceExists)) {
    throw "Namespace '$script:Namespace' does not exist. Deploy first:  ./scripts/build-and-deploy.ps1"
  }

  $logArgs = @('logs', '-n', $script:Namespace, '--tail', "$Tail", '--all-containers=true')

  if ($App -eq 'all') {
    # Label-selects every workload in the namespace and prefixes each line with
    # its pod name, so one window shows the whole stack interleaved.
    $logArgs += @('--selector', 'app', '--prefix=true', '--max-log-requests=10')
  }
  else {
    $logArgs += @('--selector', "app=$App", '--prefix=true')
  }

  if ($Follow) { $logArgs += '--follow' }
  if ($Previous) { $logArgs += '--previous' }

  Write-Step "Logs: $App"
  if ($Follow) { Write-Info 'Ctrl+C to stop.' }

  & kubectl @logArgs
}
catch {
  Write-Fail $_.Exception.Message
  exit 1
}
