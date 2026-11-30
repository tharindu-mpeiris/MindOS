# Shared helpers for the local Kubernetes scripts.
# Dot-sourced by the scripts in scripts/ — not meant to be run directly.
#
# Written for Windows PowerShell 5.1 as well as PowerShell 7, so it avoids
# 7-only syntax (ternary, ??, && chaining).

$script:Namespace = 'mindos-local'
$script:ImagePrefix = 'mindos'
$script:AllApps = @('api', 'web', 'ai', 'worker')

# Host ports the LoadBalancer Services publish on localhost.
$script:AppUrls = [ordered]@{
  web = 'http://localhost:3001'
  api = 'http://localhost:4000/api/health'
}

function Write-Step { param([string]$Message) Write-Host "`n==> $Message" -ForegroundColor Cyan }
function Write-Ok { param([string]$Message) Write-Host "    OK  $Message" -ForegroundColor Green }
function Write-Info { param([string]$Message) Write-Host "    $Message" -ForegroundColor DarkGray }
function Write-Warn2 { param([string]$Message) Write-Host "    !   $Message" -ForegroundColor Yellow }

function Write-Fail {
  param([string]$Message)
  Write-Host "`nFAILED: $Message" -ForegroundColor Red
}

function Get-RepoRoot {
  # scripts/lib/ -> scripts/ -> repo root
  return (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
}

function Test-Command {
  param([string]$Name)
  $cmd = Get-Command $Name -ErrorAction SilentlyContinue
  return ($null -ne $cmd)
}

<#
  Verifies Docker Desktop is running, its Kubernetes cluster is enabled, and
  kubectl is pointed at it. Every failure here has a concrete next step,
  because these are the four things that actually go wrong.
#>
function Assert-Prereqs {
  Write-Step 'Checking prerequisites'

  if (-not (Test-Command 'docker')) {
    throw 'docker not found on PATH. Install Docker Desktop: https://www.docker.com/products/docker-desktop'
  }
  if (-not (Test-Command 'kubectl')) {
    throw 'kubectl not found on PATH. It ships with Docker Desktop — enable Kubernetes in Settings, or install kubectl separately.'
  }

  docker info 2>&1 | Out-Null
  if ($LASTEXITCODE -ne 0) {
    throw 'Docker Desktop is not running. Start it and wait for the whale icon to stop animating.'
  }
  Write-Ok 'Docker Desktop is running'

  $context = (kubectl config current-context 2>$null)
  if ($LASTEXITCODE -ne 0 -or [string]::IsNullOrWhiteSpace($context)) {
    throw 'No kubectl context. Enable Kubernetes in Docker Desktop: Settings -> Kubernetes -> Enable Kubernetes -> Apply & Restart.'
  }
  $context = $context.Trim()

  if ($context -ne 'docker-desktop') {
    Write-Warn2 "kubectl context is '$context', not 'docker-desktop'. Switching."
    kubectl config use-context docker-desktop | Out-Null
    if ($LASTEXITCODE -ne 0) {
      throw "Could not switch to the 'docker-desktop' context. Enable Kubernetes in Docker Desktop: Settings -> Kubernetes -> Enable Kubernetes."
    }
  }

  kubectl cluster-info 2>&1 | Out-Null
  if ($LASTEXITCODE -ne 0) {
    throw 'The docker-desktop cluster is not responding. In Docker Desktop, check Settings -> Kubernetes shows a green "Kubernetes running" indicator.'
  }
  Write-Ok "Kubernetes cluster reachable (context: docker-desktop)"
}

<#
  Builds the image tag.

  Git commit when this is a repository (with a timestamp suffix on a dirty tree,
  so an uncommitted rebuild still produces a NEW tag). Version + timestamp when
  it is not. A new tag on every meaningful build is the whole mechanism behind
  the automatic rolling restart: Kubernetes rolls pods because the image field
  changed.
#>
function Get-ImageTag {
  param([string]$RepoRoot)

  $version = '0.0.0'
  $pkgPath = Join-Path $RepoRoot 'package.json'
  if (Test-Path $pkgPath) {
    $pkg = Get-Content $pkgPath -Raw | ConvertFrom-Json
    if ($pkg.version) { $version = $pkg.version }
  }

  $stamp = Get-Date -Format 'yyyyMMdd-HHmmss'

  if (Test-Command 'git') {
    Push-Location $RepoRoot
    try {
      $sha = (git rev-parse --short=8 HEAD 2>$null)
      if ($LASTEXITCODE -eq 0 -and -not [string]::IsNullOrWhiteSpace($sha)) {
        $sha = $sha.Trim()
        $dirty = (git status --porcelain 2>$null)
        if (-not [string]::IsNullOrWhiteSpace($dirty)) {
          return "$version-$sha-dirty-$stamp"
        }
        return "$version-$sha"
      }
    } finally {
      Pop-Location
    }
  }

  # Not a git repository — fall back to version + timestamp.
  return "$version-$stamp"
}

function Test-NamespaceExists {
  kubectl get namespace $script:Namespace 2>&1 | Out-Null
  return ($LASTEXITCODE -eq 0)
}

<#
  Pushes .env into the cluster as the `mindos-env` Secret.

  The Secret is the single source of configuration for every pod. Values that
  must differ inside the cluster (DATABASE_URL, REDIS_URL, AI_SERVICE_URL point
  at localhost in .env) are overridden per-container in the manifests, where an
  explicit `env` entry beats the same key coming from `envFrom`.
#>
function Sync-MindosSecret {
  param([string]$RepoRoot)

  $envPath = Join-Path $RepoRoot '.env'
  if (-not (Test-Path $envPath)) {
    throw ".env not found at $envPath. Copy it first:  Copy-Item .env.example .env   then set GEMINI_API_KEY."
  }

  $required = @('POSTGRES_USER', 'POSTGRES_PASSWORD', 'POSTGRES_DB', 'GEMINI_API_KEY', 'INTERNAL_SERVICE_TOKEN')
  $content = Get-Content $envPath
  $missing = @()
  foreach ($key in $required) {
    $hit = $content | Where-Object { $_ -match "^\s*$key\s*=\s*\S" }
    if (-not $hit) { $missing += $key }
  }
  if ($missing.Count -gt 0) {
    throw ".env is missing a value for: $($missing -join ', '). See .env.example."
  }

  $yaml = kubectl create secret generic mindos-env `
    --namespace $script:Namespace `
    --from-env-file="$envPath" `
    --dry-run=client -o yaml
  if ($LASTEXITCODE -ne 0) {
    throw 'Could not build the mindos-env Secret from .env. Check that every line is a plain KEY=value pair.'
  }
  $yaml | kubectl apply -f - | Out-Null
  if ($LASTEXITCODE -ne 0) { throw 'Failed to apply the mindos-env Secret.' }
  Write-Ok 'Secret mindos-env synced from .env'
}

<#
  Publishes docker/postgres/init.sql as a ConfigMap so the Compose and
  Kubernetes paths run the identical database bootstrap (pgvector, pg_trgm,
  uuid-ossp) rather than drifting apart in two copies.
#>
function Sync-PostgresInitConfigMap {
  param([string]$RepoRoot)

  $initSql = Join-Path $RepoRoot 'docker\postgres\init.sql'
  if (-not (Test-Path $initSql)) {
    throw "Not found: $initSql"
  }
  $yaml = kubectl create configmap postgres-init `
    --namespace $script:Namespace `
    --from-file="init.sql=$initSql" `
    --dry-run=client -o yaml
  if ($LASTEXITCODE -ne 0) { throw 'Could not build the postgres-init ConfigMap.' }
  $yaml | kubectl apply -f - | Out-Null
  if ($LASTEXITCODE -ne 0) { throw 'Failed to apply the postgres-init ConfigMap.' }
  Write-Ok 'ConfigMap postgres-init synced from docker/postgres/init.sql'
}

<#
  Substitutes __TAG__ in the manifests and writes the result to
  infra/k8s/local/.rendered. That folder is what actually gets applied, so it
  doubles as a record of exactly what was deployed — useful when a rollout
  misbehaves and you want to see the literal YAML.
#>
function Clear-RenderedManifests {
  param([string]$RepoRoot)
  $renderDir = Join-Path $RepoRoot 'infra\k8s\local\.rendered'
  if (Test-Path $renderDir) { Remove-Item $renderDir -Recurse -Force }
}

function Write-RenderedManifests {
  param(
    [string]$RepoRoot,
    [string]$Tag,
    [string[]]$FileNames
  )

  $sourceDir = Join-Path $RepoRoot 'infra\k8s\local'
  $renderDir = Join-Path $sourceDir '.rendered'

  # Accumulates across calls within one run — the folder is the record of what
  # was deployed, so the migration Job belongs in it alongside the Deployments.
  if (-not (Test-Path $renderDir)) {
    New-Item -ItemType Directory -Path $renderDir -Force | Out-Null
  }

  # UTF-8 without a BOM: a leading BOM makes the YAML parser reject the file.
  $utf8NoBom = New-Object System.Text.UTF8Encoding($false)
  $written = @()

  foreach ($name in $FileNames) {
    $src = Join-Path $sourceDir $name
    if (-not (Test-Path $src)) { throw "Manifest not found: $src" }
    $text = (Get-Content $src -Raw) -replace '__TAG__', $Tag
    $dest = Join-Path $renderDir $name
    [System.IO.File]::WriteAllText($dest, $text, $utf8NoBom)
    $written += $dest
  }

  return $written
}

<#
  Prints why a rollout stalled instead of leaving you with a bare timeout.
  Pod events explain the common cases (ImagePullBackOff, CrashLoopBackOff,
  a failing probe); the logs explain the rest.
#>
function Show-DeploymentDiagnostics {
  param([string]$Name)

  Write-Host ''
  Write-Host "--- Diagnostics for deployment/$Name ---" -ForegroundColor Yellow

  Write-Host "`n[pods]" -ForegroundColor Yellow
  kubectl get pods -n $script:Namespace -l "app=$Name" -o wide

  Write-Host "`n[recent events]" -ForegroundColor Yellow
  kubectl get events -n $script:Namespace --sort-by='.lastTimestamp' 2>$null |
    Select-Object -Last 15

  Write-Host "`n[last 40 log lines]" -ForegroundColor Yellow
  kubectl logs -n $script:Namespace -l "app=$Name" --tail=40 --all-containers=true 2>&1

  Write-Host ''
  Write-Info "More detail:  kubectl describe pod -n $script:Namespace -l app=$Name"
}

function Wait-Rollout {
  param(
    [string]$Name,
    [int]$TimeoutSeconds = 240
  )

  Write-Info "waiting for rollout: $Name"
  kubectl rollout status "deployment/$Name" -n $script:Namespace --timeout="$($TimeoutSeconds)s"
  if ($LASTEXITCODE -ne 0) {
    Show-DeploymentDiagnostics -Name $Name
    throw "Deployment '$Name' did not become ready within $TimeoutSeconds seconds."
  }
  Write-Ok "$Name is ready"
}

function Show-StackStatus {
  Write-Step 'Deployment status'
  kubectl get deployments,pods,svc -n $script:Namespace -o wide

  Write-Step 'Open in your browser'
  foreach ($key in $script:AppUrls.Keys) {
    Write-Host ("    {0,-5} {1}" -f $key, $script:AppUrls[$key]) -ForegroundColor Green
  }
}

<#
  Warns when something outside Kubernetes already holds a port a LoadBalancer
  Service wants. Docker Desktop binds those ports on localhost, so a stray
  `pnpm dev` or `docker compose up` silently wins the race and the Service
  never becomes reachable.
#>
function Test-HostPortConflicts {
  param([int[]]$Ports = @(3001, 4000))

  if (-not (Get-Command Get-NetTCPConnection -ErrorAction SilentlyContinue)) { return }

  foreach ($port in $Ports) {
    $conns = Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue
    foreach ($conn in $conns) {
      $proc = Get-Process -Id $conn.OwningProcess -ErrorAction SilentlyContinue
      if ($proc -and $proc.ProcessName -notin @('com.docker.backend', 'vpnkit', 'Docker Desktop')) {
        Write-Warn2 "Port $port is already held by $($proc.ProcessName) (pid $($proc.Id))."
        Write-Warn2 "  Stop it first, or http://localhost:$port will not reach the cluster."
        Write-Warn2 "  Usual suspects: ./run.ps1 dev servers, or 'docker compose up'."
      }
    }
  }
}
