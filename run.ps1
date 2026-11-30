# run.ps1 — start all of MindOS for local development.
#
#   Postgres + Redis  (Docker)      AI  → http://localhost:8000
#   API  → http://localhost:4000    Web → http://localhost:3001
#
# One-time setup (run once before the first ./run.ps1):
#   pnpm install
#   pnpm build
#   pnpm --filter @mindos/database db:migrate:deploy
#
# Usage:
#   ./run.ps1

$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot

# --- Free MindOS ports so stale processes can't linger (Web 3001, API 4000, AI 8000).
# Only kills node/python listeners on OUR ports — leaves other projects untouched.
Write-Host '==> Freeing MindOS ports (3001, 4000, 8000)...' -ForegroundColor Cyan
foreach ($port in 3001, 4000, 8000) {
  $conns = Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue
  foreach ($conn in $conns) {
    $proc = Get-Process -Id $conn.OwningProcess -ErrorAction SilentlyContinue
    if ($proc -and $proc.ProcessName -in @('node', 'python', 'uvicorn')) {
      Write-Host "   stopping stale $($proc.ProcessName) (pid $($proc.Id)) on port $port"
      Stop-Process -Id $proc.Id -Force -ErrorAction SilentlyContinue
    }
  }
}

Write-Host '==> Starting data plane (Postgres + Redis)...' -ForegroundColor Cyan
docker compose up -d postgres redis

# --- AI service (FastAPI). Creates the venv + installs deps on first run. ---
$aiCmd = @"
Set-Location '$root\apps\ai'
if (-not (Test-Path .venv)) {
  python -m venv .venv
  .\.venv\Scripts\Activate.ps1
  pip install -e .
} else {
  .\.venv\Scripts\Activate.ps1
}
uvicorn app.main:app --port 8000 --reload
"@
Start-Process powershell -ArgumentList '-NoExit', '-Command', $aiCmd

# --- API (NestJS, watch mode) ---
$apiCmd = "Set-Location '$root'; pnpm --filter @mindos/api dev"
Start-Process powershell -ArgumentList '-NoExit', '-Command', $apiCmd

# --- Web (Next.js on port 3001) ---
$webCmd = "Set-Location '$root'; pnpm --filter @mindos/web dev"
Start-Process powershell -ArgumentList '-NoExit', '-Command', $webCmd

Write-Host ''
Write-Host 'MindOS is starting in 3 new terminal windows:' -ForegroundColor Green
Write-Host '  Web : http://localhost:3001'
Write-Host '  API : http://localhost:4000/api'
Write-Host '  AI  : http://localhost:8000'
Write-Host ''
Write-Host 'Close those windows (or Ctrl+C in each) to stop the services.'
Write-Host 'Stop the databases with:  docker compose down'
