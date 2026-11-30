<#
.SYNOPSIS
  Port-forward the cluster-internal services to localhost for debugging.

.DESCRIPTION
  Postgres, Redis and the AI service are ClusterIP-only on purpose: they do not
  take host ports, so they cannot collide with the same services running under
  `docker compose` or `./run.ps1`. Run this when you want to reach them anyway —
  Prisma Studio, a Postgres GUI, redis-cli, or curling the AI service directly.

  Each forward opens in its own window. Close the window to stop it.

    postgres -> localhost:15432
    redis    -> localhost:16379
    ai       -> localhost:18000

  Deliberately offset ports, so a forward never fights the real service on
  5432/6379/8000.

.PARAMETER Service
  Forward just one: postgres, redis, or ai. Default is all three.

.EXAMPLE
  ./scripts/k8s-forward.ps1
  # then:  psql postgresql://mindos:mindos_dev_password@localhost:15432/mindos

.EXAMPLE
  ./scripts/k8s-forward.ps1 -Service ai
  # then:  curl http://localhost:18000/health
#>
[CmdletBinding()]
param(
  [ValidateSet('postgres', 'redis', 'ai', 'all')]
  [string]$Service = 'all'
)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'lib\k8s-common.ps1')

$forwards = [ordered]@{
  postgres = @{ Local = 15432; Remote = 5432 }
  redis    = @{ Local = 16379; Remote = 6379 }
  ai       = @{ Local = 18000; Remote = 8000 }
}

try {
  if (-not (Test-NamespaceExists)) {
    throw "Namespace '$script:Namespace' does not exist. Deploy first:  ./scripts/build-and-deploy.ps1"
  }

  $selected = $forwards.Keys
  if ($Service -ne 'all') { $selected = @($Service) }

  Write-Step 'Opening port-forwards'
  foreach ($name in $selected) {
    $local = $forwards[$name].Local
    $remote = $forwards[$name].Remote
    $cmd = "kubectl port-forward -n $script:Namespace svc/$name ${local}:${remote}"

    Start-Process powershell -ArgumentList '-NoExit', '-Command', $cmd | Out-Null
    Write-Ok "$name -> localhost:$local  (in a new window)"
  }

  Write-Host ''
  Write-Info 'Close those windows to stop forwarding.'
  Write-Host '  Prisma Studio against the cluster database:' -ForegroundColor DarkGray
  Write-Host '    $env:DATABASE_URL="postgresql://mindos:mindos_dev_password@localhost:15432/mindos?schema=public"' -ForegroundColor DarkGray
  Write-Host '    pnpm --filter @mindos/database exec prisma studio' -ForegroundColor DarkGray
}
catch {
  Write-Fail $_.Exception.Message
  exit 1
}
