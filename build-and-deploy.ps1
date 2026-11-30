# build-and-deploy.ps1 — the one command for the local Kubernetes loop.
#
#   code change -> build -> Docker image -> Docker Desktop
#                -> local Kubernetes -> http://localhost:3001
#
# Usage:
#   ./build-and-deploy.ps1                 # full build + deploy
#   ./build-and-deploy.ps1 -Only web       # rebuild just the web app (fastest)
#   ./build-and-deploy.ps1 -Logs           # deploy, then tail logs
#   ./build-and-deploy.ps1 -Restart        # force a rolling restart
#
# Everything lives in scripts/. See docs/local-k8s.md for the full guide.

& (Join-Path $PSScriptRoot 'scripts\build-and-deploy.ps1') @args
exit $LASTEXITCODE
