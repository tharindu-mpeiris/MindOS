# 10 — CI/CD

There is no `.github/` directory today. This is the pipeline to add.

## Pipeline

```mermaid
graph LR
    PR["Push / PR"] --> CHECK["Code check<br/>lint, format, typecheck"]
    CHECK --> TEST["Test<br/>unit, integration, e2e"]
    TEST --> SEC["Security scan<br/>deps, secrets, SAST, IaC"]
    SEC --> BUILD["Docker build<br/>multi-arch, cached"]
    BUILD --> PUSH["Push to registry<br/>+ SBOM + sign"]
    PUSH --> MIG["DB migrate<br/>expand-only"]
    MIG --> DEP["Deploy<br/>staging → prod"]
    DEP --> HEALTH["Health check<br/>smoke + probes"]
    HEALTH -->|fail| RB["Rollback"]
    HEALTH -->|pass| DONE["Done"]
```

Branch strategy: trunk-based. `main` is always deployable. PRs run checks
through `BUILD`; merges to `main` deploy to staging automatically; production is
a manual approval gate.

## Turborepo caching

The repo already uses Turborepo. Remote caching is what makes CI fast enough
that people do not start skipping it — a full cold build of four apps plus three
packages is several minutes, and most PRs touch one of them.

```json
// turbo.json
{
  "$schema": "https://turbo.build/schema.json",
  "globalDependencies": [".env.example", "tsconfig.base.json"],
  "tasks": {
    "build":     { "dependsOn": ["^build"], "outputs": ["dist/**", ".next/**", "!.next/cache/**"] },
    "typecheck": { "dependsOn": ["^build"], "outputs": [] },
    "lint":      { "outputs": [] },
    "test":      { "dependsOn": ["^build"], "outputs": ["coverage/**"] },
    "test:e2e":  { "dependsOn": ["build"], "outputs": [], "cache": false }
  }
}
```

`^build` on `typecheck` and `test` is required, not cosmetic: `@mindos/shared`
and `@mindos/database` compile to `dist/` and the apps consume the built output.
Without the dependency edge, CI typechecks against stale or missing artifacts —
the same constraint the README already documents for local development.

## Workflows

### `ci.yml` — every push and PR

```yaml
name: CI
on:
  push: { branches: [main] }
  pull_request:

concurrency:
  group: ci-${{ github.ref }}
  cancel-in-progress: true

env:
  TURBO_TOKEN: ${{ secrets.TURBO_TOKEN }}
  TURBO_TEAM: ${{ vars.TURBO_TEAM }}

jobs:
  check:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with: { fetch-depth: 0 }        # turbo needs history for affected-detection
      - uses: pnpm/action-setup@v4
        with: { version: 9.12.0 }
      - uses: actions/setup-node@v4
        with: { node-version: 20, cache: pnpm }
      - run: pnpm install --frozen-lockfile
      - run: pnpm format --check
      - run: pnpm lint
      - run: pnpm typecheck

  test:
    runs-on: ubuntu-latest
    needs: check
    services:
      postgres:
        image: pgvector/pgvector:pg16
        env:
          POSTGRES_PASSWORD: postgres
          POSTGRES_DB: mindos_test
        options: >-
          --health-cmd pg_isready --health-interval 5s
          --health-timeout 5s --health-retries 10
        ports: ['5432:5432']
      redis:
        image: redis:7-alpine
        options: >-
          --health-cmd "redis-cli ping" --health-interval 5s --health-retries 10
        ports: ['6379:6379']
    env:
      DATABASE_URL: postgresql://postgres:postgres@localhost:5432/mindos_test
      REDIS_URL: redis://localhost:6379
    steps:
      - uses: actions/checkout@v4
      - uses: pnpm/action-setup@v4
        with: { version: 9.12.0 }
      - uses: actions/setup-node@v4
        with: { node-version: 20, cache: pnpm }
      - run: pnpm install --frozen-lockfile
      - run: pnpm --filter @mindos/database db:migrate:deploy
      - run: pnpm test -- --coverage
      - uses: actions/upload-artifact@v4
        if: always()
        with: { name: coverage, path: '**/coverage/**' }

  test-python:
    runs-on: ubuntu-latest
    needs: check
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-python@v5
        with: { python-version: '3.12', cache: pip }
      - run: pip install -e "apps/ai[dev]" -e "apps/voice[dev]"
      - run: ruff check apps/ai apps/voice
      - run: mypy apps/ai/app apps/voice/app
      - run: pytest apps/ai apps/voice --cov
```

### `security.yml`

```yaml
name: Security
on:
  pull_request:
  push: { branches: [main] }
  schedule: [{ cron: '0 3 * * 1' }]     # catches newly-disclosed CVEs

jobs:
  deps:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: pnpm/action-setup@v4
        with: { version: 9.12.0 }
      - run: pnpm audit --audit-level high
      - uses: actions/setup-python@v5
        with: { python-version: '3.12' }
      - run: pip install pip-audit && pip-audit -r apps/ai/requirements.txt

  secrets:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with: { fetch-depth: 0 }
      - uses: gitleaks/gitleaks-action@v2
        env: { GITHUB_TOKEN: ${{ secrets.GITHUB_TOKEN }} }

  sast:
    runs-on: ubuntu-latest
    permissions: { security-events: write }
    steps:
      - uses: actions/checkout@v4
      - uses: github/codeql-action/init@v3
        with: { languages: 'javascript-typescript,python' }
      - uses: github/codeql-action/analyze@v3

  iac:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: aquasecurity/trivy-action@master
        with:
          scan-type: config
          scan-ref: infra/
          severity: HIGH,CRITICAL
          exit-code: '1'
```

The gitleaks job earns its place immediately: this repo has a committed-adjacent
`.env` next to `.env.example`, which is exactly the pattern that leads to a
secret landing in history.

### `build.yml` — reusable

```yaml
name: Build image
on:
  workflow_call:
    inputs:
      app:        { type: string, required: true }
      dockerfile: { type: string, required: true }
    outputs:
      digest: { value: ${{ jobs.build.outputs.digest }} }

jobs:
  build:
    runs-on: ubuntu-latest
    permissions: { contents: read, packages: write, id-token: write }
    outputs:
      digest: ${{ steps.push.outputs.digest }}
    steps:
      - uses: actions/checkout@v4
      - uses: docker/setup-buildx-action@v3
      - uses: docker/login-action@v3
        with:
          registry: ghcr.io
          username: ${{ github.actor }}
          password: ${{ secrets.GITHUB_TOKEN }}

      - uses: docker/metadata-action@v5
        id: meta
        with:
          images: ghcr.io/${{ github.repository }}/${{ inputs.app }}
          tags: |
            type=sha,format=long
            type=ref,event=branch

      - uses: docker/build-push-action@v6
        id: push
        with:
          context: .
          file: ${{ inputs.dockerfile }}
          push: true
          tags: ${{ steps.meta.outputs.tags }}
          labels: ${{ steps.meta.outputs.labels }}
          cache-from: type=gha,scope=${{ inputs.app }}
          cache-to: type=gha,scope=${{ inputs.app }},mode=max
          provenance: true
          sbom: true

      - uses: aquasecurity/trivy-action@master
        with:
          image-ref: ghcr.io/${{ github.repository }}/${{ inputs.app }}@${{ steps.push.outputs.digest }}
          severity: HIGH,CRITICAL
          exit-code: '1'
          ignore-unfixed: true

      - uses: sigstore/cosign-installer@v3
      - run: cosign sign --yes ghcr.io/${{ github.repository }}/${{ inputs.app }}@${{ steps.push.outputs.digest }}
```

Images are consumed **by digest**, matching the manifests in
[09-deployment.md](09-deployment.md). Tags are mutable; digests are not, and a
mutable tag in a manifest means you cannot be certain what is running.

### `deploy.yml`

```yaml
name: Deploy
on:
  push: { branches: [main] }
  workflow_dispatch:
    inputs:
      environment: { type: choice, options: [staging, production] }

permissions: { id-token: write, contents: read }   # OIDC — no static AWS keys

jobs:
  images:
    strategy:
      matrix:
        include:
          - { app: api,    dockerfile: apps/api/Dockerfile }
          - { app: web,    dockerfile: apps/web/Dockerfile }
          - { app: ai,     dockerfile: apps/ai/Dockerfile }
          - { app: voice,  dockerfile: apps/voice/Dockerfile }
          - { app: worker, dockerfile: apps/worker/Dockerfile }
    uses: ./.github/workflows/build.yml
    with: { app: '${{ matrix.app }}', dockerfile: '${{ matrix.dockerfile }}' }

  migrate:
    needs: images
    runs-on: ubuntu-latest
    environment: ${{ inputs.environment || 'staging' }}
    steps:
      - uses: actions/checkout@v4
      - uses: aws-actions/configure-aws-credentials@v4
        with:
          role-to-assume: ${{ secrets.AWS_DEPLOY_ROLE }}
          aws-region: ${{ vars.AWS_REGION }}
      - run: |
          # Expand-only. A migration that drops or renames must ship in a
          # separate, later release — see doc 06.
          pnpm --filter @mindos/database db:migrate:deploy

  deploy:
    needs: migrate
    runs-on: ubuntu-latest
    environment: ${{ inputs.environment || 'staging' }}
    steps:
      - uses: actions/checkout@v4
      - uses: aws-actions/configure-aws-credentials@v4
        with:
          role-to-assume: ${{ secrets.AWS_DEPLOY_ROLE }}
          aws-region: ${{ vars.AWS_REGION }}
      - run: aws eks update-kubeconfig --name mindos-${{ inputs.environment || 'staging' }}
      - run: |
          helm upgrade --install mindos ./infra/helm/mindos \
            --namespace mindos --create-namespace \
            --values ./infra/helm/values.${{ inputs.environment || 'staging' }}.yaml \
            --set images.api.digest=${{ needs.images.outputs.api-digest }} \
            --atomic --timeout 15m --wait

  smoke:
    needs: deploy
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - run: ./scripts/smoke-test.sh ${{ vars.API_URL }}
      - if: failure()
        run: helm rollback mindos --namespace mindos --wait
```

`--atomic --wait` gives automatic rollback when pods fail to become ready. The
explicit `helm rollback` on smoke-test failure covers the case where pods are
healthy but behavior is broken — which is the more common and more dangerous
failure.

## Migration safety

Deploys and migrations race: during a rolling update, old and new code run
simultaneously against one schema. The rule:

> **Every migration must be compatible with the currently deployed code.**

Expand / contract, always:

| Change | Wrong | Right |
|---|---|---|
| Rename column | `RENAME` in one release | Add new → dual-write → backfill → switch reads → drop old (3 releases) |
| Add required column | `NOT NULL` with no default | Nullable → backfill → add constraint |
| Drop column | Drop with the code change | Stop writing → release → drop next release |
| Add index | `CREATE INDEX` | `CREATE INDEX CONCURRENTLY` — a plain create takes an exclusive lock |

Rollback is code-only. A rolled-back deploy must work against the newer schema,
which expand-only guarantees. `prisma migrate deploy` cannot roll back, and
attempting a down-migration during an incident is how a bad deploy becomes data
loss.

## Smoke tests

Cheap, fast, and specific to what actually breaks:

```bash
#!/usr/bin/env bash
set -euo pipefail
API="$1"

# Liveness + readiness
curl -fsS "$API/api/health" | jq -e '.status == "ok"'
curl -fsS "$API/api/health/ready" | jq -e '.checks.database.ok and .checks.redis.ok'

# Tool registry resolves — catches MCP wiring breakage
curl -fsS "$API/api/tools" | jq -e '.tools | length > 0'

# Retrieval works end to end — catches pgvector/AI-service breakage
curl -fsS -X POST "$API/api/search" \
  -H 'content-type: application/json' \
  -d '{"query":"smoke test","limit":1}' | jq -e 'has("hits")'

# A full turn completes — the highest-value single check
curl -fsS -X POST "$API/api/chats" -H 'content-type: application/json' \
  -d '{"title":"smoke"}' | jq -er '.id' > /tmp/chat_id

echo "smoke ok"
```

The last check is worth the extra complexity: health endpoints pass regularly
while the agent loop is broken, and a turn exercises the model client, the tool
registry, retrieval, and persistence in one call.

## Deployment cadence

| Environment | Trigger | Approval | Rollback |
|---|---|---|---|
| dev | local | — | — |
| staging | merge to `main` | automatic | automatic on smoke failure |
| production | manual dispatch | one reviewer | `helm rollback` |

Production behind manual dispatch, not auto-deploy on merge. With live voice
sessions in flight, a deploy is a user-visible event even with graceful drain —
it should be a decision, not a side effect of merging.
