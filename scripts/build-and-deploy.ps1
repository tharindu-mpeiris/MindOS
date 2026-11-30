<#
.SYNOPSIS
  Build MindOS and deploy it to the Kubernetes cluster built into Docker Desktop.

.DESCRIPTION
  One command for the whole loop:

    code change -> build -> Docker image -> Docker Desktop -> local Kubernetes -> http://localhost:3001

  What it does, in order:
    1. Verifies Docker Desktop and its Kubernetes cluster are up.
    2. Computes a unique image tag (git commit, or version + timestamp).
    3. Syncs .env into the cluster as a Secret.
    4. Starts Postgres + Redis and waits for them.
    5. Builds one Docker image per app, straight into Docker Desktop's image
       store — no registry, no push, no cloud.
    6. Runs Prisma migrations as a Kubernetes Job.
    7. Applies the Deployments with the new tag, which triggers a rolling
       update automatically.
    8. Waits on health checks and prints the status and URLs.

.PARAMETER Only
  Rebuild and redeploy just these apps: api, web, ai, worker.
  Everything else keeps running on the image it already has. This is the fast
  path for daily work — use it after one full deploy has succeeded.

.PARAMETER SkipBuild
  Redeploy the manifests without rebuilding any image. Useful after editing
  only the YAML.

.PARAMETER SkipMigrate
  Do not run Prisma migrations.

.PARAMETER Restart
  Force a rolling restart even when the image tag has not changed.

.PARAMETER Tag
  Use an explicit image tag instead of a computed one.

.PARAMETER Logs
  Tail application logs once the deploy is healthy.

.EXAMPLE
  ./scripts/build-and-deploy.ps1
  Full build and deploy of the whole stack.

.EXAMPLE
  ./scripts/build-and-deploy.ps1 -Only web
  Rebuild and roll out only the web app (the quickest inner loop).
#>
[CmdletBinding()]
param(
  [ValidateSet('api', 'web', 'ai', 'worker')]
  [string[]]$Only,

  [switch]$SkipBuild,
  [switch]$SkipMigrate,
  [switch]$Restart,
  [string]$Tag,
  [switch]$Logs
)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'lib\k8s-common.ps1')

$root = Get-RepoRoot
$startedAt = Get-Date

# Reads .env into a hashtable. Only used for the NEXT_PUBLIC_* build args —
# everything else reaches the pods through the Secret at runtime.
function Read-DotEnv {
  param([string]$Path)
  $map = @{}
  if (-not (Test-Path $Path)) { return $map }
  foreach ($line in Get-Content $Path) {
    if ($line -match '^\s*#') { continue }
    if ($line -notmatch '=') { continue }
    $idx = $line.IndexOf('=')
    $key = $line.Substring(0, $idx).Trim()
    $val = $line.Substring($idx + 1).Trim()
    if ($key) { $map[$key] = $val }
  }
  return $map
}

function Get-EnvOrDefault {
  param([hashtable]$Map, [string]$Key, [string]$Default)
  if ($Map.ContainsKey($Key) -and -not [string]::IsNullOrWhiteSpace($Map[$Key])) {
    return $Map[$Key]
  }
  return $Default
}

try {
  Push-Location $root

  # ── 1. Prerequisites ──────────────────────────────────────────────────────
  Assert-Prereqs
  Test-HostPortConflicts -Ports @(3001, 4000)

  $apps = $script:AllApps
  if ($Only) { $apps = $Only }

  # ── 2. Image tag ──────────────────────────────────────────────────────────
  Write-Step 'Resolving image tag'
  if ([string]::IsNullOrWhiteSpace($Tag)) {
    $Tag = Get-ImageTag -RepoRoot $root
  }
  Write-Ok "tag: $Tag"
  Write-Info "apps: $($apps -join ', ')"
  Clear-RenderedManifests -RepoRoot $root

  # ── 3. Namespace, config, secrets ─────────────────────────────────────────
  Write-Step 'Applying namespace and configuration'
  kubectl apply -f (Join-Path $root 'infra\k8s\local\00-namespace.yaml') | Out-Null
  if ($LASTEXITCODE -ne 0) { throw 'Failed to create the mindos-local namespace.' }
  Write-Ok 'Namespace mindos-local'
  Sync-MindosSecret -RepoRoot $root
  Sync-PostgresInitConfigMap -RepoRoot $root

  # ── 4. Data plane ─────────────────────────────────────────────────────────
  # Applied before the image builds so Postgres and Redis boot while Docker is
  # still working — by the time the images are ready, the database usually is.
  Write-Step 'Starting Postgres and Redis'
  kubectl apply -f (Join-Path $root 'infra\k8s\local\10-postgres.yaml') | Out-Null
  kubectl apply -f (Join-Path $root 'infra\k8s\local\11-redis.yaml') | Out-Null
  if ($LASTEXITCODE -ne 0) { throw 'Failed to apply the data plane manifests.' }
  Write-Ok 'Manifests applied (starting in the background)'

  # ── 5. Build images ───────────────────────────────────────────────────────
  # Images land in Docker Desktop's local image store. Its Kubernetes node
  # reads from that same store, so there is nothing to push: the manifests use
  # imagePullPolicy: IfNotPresent and Kubernetes finds the image locally.
  # Migrations need the `migrate` image at the current tag, and that image is
  # built from the API Dockerfile — so they only run when the API is part of
  # this build.
  $needMigrate = (-not $SkipMigrate) -and (-not $SkipBuild) -and ($apps -contains 'api')
  if (-not $needMigrate) {
    if ($SkipMigrate) { Write-Warn2 'Skipping migrations (-SkipMigrate).' }
    elseif ($SkipBuild) { Write-Warn2 'Skipping migrations: -SkipBuild means no migration image was built for this tag.' }
    else { Write-Warn2 'Skipping migrations: -Only does not include api (the migration image is built alongside it).' }
  }

  if ($SkipBuild) {
    Write-Step 'Skipping image builds (-SkipBuild)'
  }
  else {
    $dotenv = Read-DotEnv (Join-Path $root '.env')

    foreach ($app in $apps) {
      Write-Step "Building image: $script:ImagePrefix/$app`:$Tag"
      $buildStart = Get-Date

      switch ($app) {
        'web' {
          # NEXT_PUBLIC_* are compiled into the browser bundle, so they must be
          # build args. They point at the localhost ports the LoadBalancer
          # Services publish, which is where the browser will look.
          $dockerArgs = @(
            'build',
            '-f', 'apps/web/Dockerfile',
            '-t', "$script:ImagePrefix/web`:$Tag",
            '--build-arg', 'NEXT_PUBLIC_API_URL=http://localhost:4000',
            '--build-arg', 'NEXT_PUBLIC_WS_URL=ws://localhost:4000',
            '--build-arg', "NEXT_PUBLIC_LOCAL_USER_NAME=$(Get-EnvOrDefault $dotenv 'NEXT_PUBLIC_LOCAL_USER_NAME' 'Demo User')",
            '--build-arg', "NEXT_PUBLIC_LIVEKIT_URL=$(Get-EnvOrDefault $dotenv 'NEXT_PUBLIC_LIVEKIT_URL' '')",
            '.'
          )
        }
        'ai' {
          # This one builds from apps/ai: the FastAPI service has no workspace
          # dependencies, so a smaller context means a faster build.
          $dockerArgs = @(
            'build',
            '-f', 'apps/ai/Dockerfile',
            '-t', "$script:ImagePrefix/ai`:$Tag",
            'apps/ai'
          )
        }
        default {
          $dockerArgs = @(
            'build',
            '-f', "apps/$app/Dockerfile",
            '-t', "$script:ImagePrefix/$app`:$Tag",
            '.'
          )
        }
      }

      & docker @dockerArgs
      if ($LASTEXITCODE -ne 0) { throw "docker build failed for '$app'." }
      Write-Ok "$app built in $([int]((Get-Date) - $buildStart).TotalSeconds)s"
    }

    if ($needMigrate) {
      Write-Step "Building image: $script:ImagePrefix/migrate`:$Tag"
      # The `migrate` stage of the API Dockerfile. Its layers were just built
      # for the API image, so this is nearly free.
      & docker build -f apps/api/Dockerfile --target migrate -t "$script:ImagePrefix/migrate`:$Tag" .
      if ($LASTEXITCODE -ne 0) { throw 'docker build failed for the migration image.' }
      Write-Ok 'migrate built'
    }
  }

  # ── 6. Wait for the data plane ────────────────────────────────────────────
  Write-Step 'Waiting for Postgres and Redis'
  Wait-Rollout -Name 'postgres' -TimeoutSeconds 240
  Wait-Rollout -Name 'redis' -TimeoutSeconds 120

  # ── 7. Database migrations ────────────────────────────────────────────────
  if ($needMigrate) {
    Write-Step 'Running database migrations'
    # Jobs are immutable, so the previous one has to go before this one lands.
    kubectl delete job mindos-migrate -n $script:Namespace --ignore-not-found --wait=true | Out-Null

    $migrateFile = (Write-RenderedManifests -RepoRoot $root -Tag $Tag -FileNames @('20-migrate-job.yaml'))[0]
    kubectl apply -f $migrateFile | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'Failed to create the migration Job.' }

    kubectl wait --for=condition=complete job/mindos-migrate -n $script:Namespace --timeout=300s 2>&1 | Out-Null
    if ($LASTEXITCODE -ne 0) {
      Write-Fail 'Migrations did not complete.'
      kubectl logs job/mindos-migrate -n $script:Namespace --tail=60 --all-containers=true 2>&1
      throw 'Prisma migration Job failed. See the log above.'
    }
    Write-Ok 'Migrations applied'
  }

  # ── 8. Deploy ─────────────────────────────────────────────────────────────
  # The manifests carry an image tag that changed this run, so `kubectl apply`
  # is itself the trigger for the rolling update. Nothing else is needed.
  Write-Step 'Deploying to Kubernetes'
  $manifestFor = @{ api = '30-api.yaml'; web = '31-web.yaml'; ai = '32-ai.yaml'; worker = '33-worker.yaml' }
  $fileNames = @()
  foreach ($app in $apps) { $fileNames += $manifestFor[$app] }

  $rendered = Write-RenderedManifests -RepoRoot $root -Tag $Tag -FileNames $fileNames
  foreach ($file in $rendered) {
    kubectl apply -f $file | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "kubectl apply failed for $file" }
  }
  Write-Ok "Applied $($rendered.Count) manifest(s) at tag $Tag"
  Write-Info "Rendered YAML: infra\k8s\local\.rendered"

  if ($Restart) {
    Write-Step 'Forcing a rolling restart (-Restart)'
    foreach ($app in $apps) {
      kubectl rollout restart "deployment/$app" -n $script:Namespace | Out-Null
    }
  }

  # ── 9. Health checks ──────────────────────────────────────────────────────
  Write-Step 'Waiting for health checks'
  foreach ($app in $apps) {
    Wait-Rollout -Name $app -TimeoutSeconds 300
  }

  # ── 10. Status ────────────────────────────────────────────────────────────
  Show-StackStatus

  $elapsed = [int]((Get-Date) - $startedAt).TotalSeconds
  Write-Host "`nDeployed $Tag in ${elapsed}s." -ForegroundColor Green
  Write-Host 'Logs:    ./scripts/k8s-logs.ps1 -Follow' -ForegroundColor DarkGray
  Write-Host 'Status:  ./scripts/k8s-status.ps1' -ForegroundColor DarkGray
  Write-Host 'Stop:    ./scripts/k8s-down.ps1' -ForegroundColor DarkGray

  if ($Logs) {
    & (Join-Path $PSScriptRoot 'k8s-logs.ps1') -Follow
  }
}
catch {
  Write-Fail $_.Exception.Message
  exit 1
}
finally {
  Pop-Location -ErrorAction SilentlyContinue
}
