# Local Kubernetes — build and deploy on your own machine

Run the whole of MindOS on the Kubernetes cluster built into Docker Desktop, with
one command:

```bash
python deploy.py
```

```
code change → build → Docker image → Docker Desktop → local Kubernetes → http://localhost:3001
```

No AWS, no Azure, no GCP, no Docker Hub, no `docker push`. Everything stays on
your laptop.

**Two front doors, same pipeline.** `deploy.py` (Python 3, standard library
only) is the primary one and works from any shell. `./build-and-deploy.ps1` and
the scripts in `scripts/` are the PowerShell equivalents. Use whichever you
prefer — they drive the same manifests in `infra/k8s/local/`.

| Task | Python | PowerShell |
|---|---|---|
| Build + deploy | `python deploy.py` | `./build-and-deploy.ps1` |
| One app only | `python deploy.py --only web` | `./build-and-deploy.ps1 -Only web` |
| Status | `python deploy.py status` | `./scripts/k8s-status.ps1` |
| Logs | `python deploy.py logs -f` | `./scripts/k8s-logs.ps1 -Follow` |
| Stop | `python deploy.py down` | `./scripts/k8s-down.ps1` |
| Port-forward db | — | `./scripts/k8s-forward.ps1` |

---

## Table of contents

1. [When to use this instead of `./run.ps1`](#1-when-to-use-this-instead-of-runps1)
2. [One-time setup](#2-one-time-setup)
3. [The daily loop](#3-the-daily-loop)
4. [What the command actually does](#4-what-the-command-actually-does)
5. [Viewing the app, logs, and status](#5-viewing-the-app-logs-and-status)
6. [Debugging](#6-debugging)
7. [Folder structure](#7-folder-structure)
8. [How it works](#8-how-it-works)
9. [Troubleshooting](#9-troubleshooting)

---

## 1. When to use this instead of `./run.ps1`

| | `./run.ps1` | `python deploy.py` |
|---|---|---|
| What runs | Node/Python processes on the host | Containers in Kubernetes |
| Feedback speed | Instant (hot reload) | ~1–5 min full, ~15s single app |
| What it proves | Your code works | Your code works **as it will be deployed** |
| Use it for | Writing features | Verifying images, probes, config, rollouts |

Use `./run.ps1` for minute-to-minute coding. Use this when you want to check the
containerised, production-shaped version — before a release, after touching a
Dockerfile, or when a bug only shows up in a built image.

**They cannot both run at once.** Both want host ports 3001 and 4000. Stop one
before starting the other. The deploy script warns you if a port is taken.

---

## 2. One-time setup

### Step 1 — Enable Kubernetes in Docker Desktop

1. Open **Docker Desktop**.
2. Click the **gear icon** (Settings), top right.
3. Choose **Kubernetes** in the left sidebar.
4. Tick **Enable Kubernetes**.
5. Click **Apply & Restart**.

The first enable downloads the cluster images and takes **5–10 minutes**. You are
done when the indicator at the bottom-left of Docker Desktop reads
**"Kubernetes running"** in green.

Give Docker Desktop enough resources — Settings → Resources. The full MindOS
stack needs roughly **6 GB RAM** and **4 CPUs** to be comfortable.

Verify from a terminal:

```bash
kubectl config use-context docker-desktop
```

```bash
kubectl get nodes
```

You should see one node named `docker-desktop` with status `Ready`.

### Step 2 — Create your `.env`

The deploy pushes your `.env` into the cluster as a Kubernetes Secret, so it has
to exist and be filled in.

```bash
copy .env.example .env
```

Then set `GEMINI_API_KEY` (free tier is enough — https://aistudio.google.com/apikey).
The deploy refuses to start if any of `POSTGRES_USER`, `POSTGRES_PASSWORD`,
`POSTGRES_DB`, `GEMINI_API_KEY`, or `INTERNAL_SERVICE_TOKEN` is empty.

### Step 3 — Deploy

```bash
python deploy.py
```

The first run takes **5–15 minutes** — it downloads base images and installs the
whole pnpm workspace inside Docker. Every later run reuses those cached layers:
a full rebuild is 1–5 minutes, a single app around 15 seconds.

When it finishes, open **http://localhost:3001**.

---

## 3. The daily loop

```bash
# Full stack: build all four apps, migrate, roll out
python deploy.py
```

```bash
# Fastest inner loop: rebuild and roll out one app only (~15s)
python deploy.py --only web
```

```bash
# Two apps at once
python deploy.py --only api worker
```

| Flag | What it does |
|---|---|
| `--only api web` | Rebuild and redeploy just those apps. Others keep running untouched. |
| `--skip-build` | Re-apply the manifests without rebuilding images (after editing YAML). |
| `--skip-migrate` | Skip Prisma migrations. |
| `--restart` | Force a rolling restart even if the image tag did not change. |
| `--tag v1.2.3` | Use an explicit image tag instead of a computed one. |

`--only` is the one you will use most. Rebuilding just `web` after a UI change
is about 15 seconds, versus a few minutes for everything.

There is also a pnpm alias for the PowerShell scripts if you prefer:

```bash
pnpm k8s:deploy
```

```bash
pnpm k8s:status
```

---

## 4. What the command actually does

`python deploy.py` runs these ten steps in order and stops at the first failure
with a readable message:

1. **Checks prerequisites** — Docker Desktop running, Kubernetes enabled,
   `kubectl` pointed at the `docker-desktop` context. Switches the context for
   you if it is wrong.
2. **Computes an image tag.** A git commit if this is a repository
   (`0.1.0-a1b2c3d4`, plus `-dirty-<timestamp>` when you have uncommitted
   changes), otherwise version + timestamp (`0.1.0-20260812-165500`). **The tag
   is new on every meaningful build — that is the mechanism that makes
   Kubernetes restart the app automatically.**
3. **Syncs `.env`** into the cluster as the `mindos-env` Secret, and
   `docker/postgres/init.sql` as the `postgres-init` ConfigMap.
4. **Starts Postgres and Redis** (applied early, so they boot while images build).
5. **Builds one Docker image per app** into Docker Desktop's local image store.
6. **Waits for Postgres and Redis** to pass their readiness probes.
7. **Runs Prisma migrations** as a Kubernetes Job, and waits for it to complete.
8. **Applies the Deployments** with the new tag. Because the image field changed,
   Kubernetes performs a rolling update on its own.
9. **Waits on health checks** — `kubectl rollout status` per deployment. If one
   stalls, it prints the pods, the recent events, and the last 40 log lines
   instead of a bare timeout.
10. **Prints the status** and the URLs to open.

---

## 5. Viewing the app, logs, and status

### In the browser

| | URL |
|---|---|
| Web app | **http://localhost:3001** |
| API health | http://localhost:4000/api/health |

These work with no port-forward and no Ingress controller: Docker Desktop
publishes `LoadBalancer` Services straight onto localhost.

### Status

```bash
python deploy.py status
```

Shows each deployment with its **current image tag** (so you can confirm your
build actually rolled out), pod state, services, and — when something is not
ready — the recent cluster events explaining why.

### Logs

```bash
python deploy.py logs -f
```

```bash
python deploy.py logs --app api -f
```

```bash
# When a pod is in CrashLoopBackOff, the crash is in the PREVIOUS container's log
python deploy.py logs --app api --previous
```

`--app` accepts `api`, `web`, `ai`, `worker`, `postgres`, `redis`, or `all`.

### Stopping

```bash
# Stop the apps, keep Postgres/Redis and your data
python deploy.py down
```

```bash
# Also stop the data plane (the volume and its contents survive)
python deploy.py down --include-data
```

```bash
# Full reset — deletes the namespace AND the database volume. Asks first.
python deploy.py down --all
```

---

## 6. Debugging

### Reach Postgres, Redis, or the AI service

They are `ClusterIP` on purpose — they take no host ports, so they can never
collide with the same services under `docker compose`. To reach them:

```bash
./scripts/k8s-forward.ps1
```

| Service | Local address |
|---|---|
| Postgres | `localhost:15432` |
| Redis | `localhost:16379` |
| AI service | `localhost:18000` |

The ports are deliberately offset so a forward never fights the real service on
5432 / 6379 / 8000.

Prisma Studio against the cluster database:

```bash
$env:DATABASE_URL="postgresql://mindos:mindos_dev_password@localhost:15432/mindos?schema=public"; pnpm --filter @mindos/database exec prisma studio
```

### Open a shell inside a running pod

```bash
kubectl exec -it -n mindos-local deployment/api -- sh
```

### See exactly what was deployed

Every run writes the manifests it applied, with the image tag substituted, to
`infra/k8s/local/.rendered/`. When a rollout misbehaves, read the literal YAML
that Kubernetes received.

### Describe a failing pod

```bash
kubectl describe pod -n mindos-local -l app=api
```

---

## 7. Folder structure

```
MindOS/
├── deploy.py                   # ← the one command (Python, stdlib only)
├── build-and-deploy.ps1        # ← the same thing, PowerShell
├── .dockerignore               # keeps the build context small (big speed win)
│
├── scripts/                    # PowerShell equivalents of deploy.py
│   ├── build-and-deploy.ps1    # the pipeline
│   ├── k8s-status.ps1          # what is running, on which image
│   ├── k8s-logs.ps1            # tail logs
│   ├── k8s-forward.ps1         # reach postgres / redis / ai
│   ├── k8s-down.ps1            # stop or reset
│   └── lib/
│       └── k8s-common.ps1      # shared helpers: prereq checks, tagging, waits
│
├── infra/k8s/local/            # the local cluster (this document)
│   ├── 00-namespace.yaml       # namespace mindos-local
│   ├── 10-postgres.yaml        # Postgres 16 + pgvector, PVC, Service
│   ├── 11-redis.yaml           # Redis, Service
│   ├── 20-migrate-job.yaml     # Prisma migrations as a Job
│   ├── 30-api.yaml             # NestJS API   → localhost:4000
│   ├── 31-web.yaml             # Next.js web  → localhost:3001
│   ├── 32-ai.yaml              # FastAPI AI   (cluster-internal)
│   ├── 33-worker.yaml          # BullMQ worker (no Service)
│   └── .rendered/              # generated: exactly what was applied (gitignored)
│
├── infra/k8s/*.yaml            # unrelated: the AWS/EKS production manifests
│
└── apps/
    ├── api/Dockerfile          # also provides the `migrate` build stage
    ├── web/Dockerfile          # Next.js standalone output
    ├── ai/Dockerfile           # FastAPI
    └── worker/Dockerfile       # BullMQ consumer
```

`infra/k8s/local/` is entirely separate from the flat `infra/k8s/*.yaml` files,
which target AWS EKS with images from `ghcr.io`. Nothing here touches those.

---

## 8. How it works

### No registry, no push

Docker Desktop's Kubernetes node shares the **same image store** as the Docker
daemon. An image you build with `docker build` is immediately visible to the
cluster — there is nothing to push and no local registry to run.

Two things make that work:

- **`imagePullPolicy: IfNotPresent`** on every container. The default policy for
  a `:latest` tag is `Always`, which would send Kubernetes to Docker Hub looking
  for `mindos/api` and fail with `ImagePullBackOff`.
- **A unique tag per build.** The image only ever exists locally, so the tag is
  purely a local identifier.

### Automatic restart on image change

This is the part people usually reach for a tool to solve. It needs none:

1. Each build produces a new tag, e.g. `0.1.0-20260812-165500`.
2. The script substitutes it into the manifests and runs `kubectl apply`.
3. Kubernetes sees the pod template changed, and performs a rolling update.

`maxSurge: 1, maxUnavailable: 0` on the API and web means the new pod must pass
its readiness probe **before** the old one is removed — so http://localhost:3001
keeps answering across a rebuild.

If the tag happens to be identical (a clean git tree, rebuilt with no changes),
nothing rolls — which is correct. Use `-Restart` to force it.

### Health checks

| Service | Probe |
|---|---|
| api | `GET /api/health` — startup (90s budget), readiness, liveness |
| web | `GET /` — Next.js has no health route, and the root renders without the API |
| ai | `GET /health` |
| worker | none — it consumes queues and never listens; the kubelet restarts it if the process exits |
| postgres | `pg_isready` |
| redis | `redis-cli ping` |

The startup probe is what lets a slow cold start take 90 seconds without the
liveness probe killing the pod mid-boot.

### Configuration

`.env` becomes the `mindos-env` Secret, and every pod loads all of it via
`envFrom`. Values that must differ inside the cluster are then overridden
per-container:

| Key | In `.env` | In the cluster |
|---|---|---|
| `DATABASE_URL` | `localhost:5432` | `postgres:5432` |
| `REDIS_URL` | `localhost:6379` | `redis:6379` |
| `AI_SERVICE_URL` | `localhost:8000` | `ai:8000` |

An explicit `env` entry always wins over the same key from `envFrom`, which is
what makes that override work. The Postgres credentials are read from the same
Secret by both the database and the apps, so they cannot drift apart.

`NEXT_PUBLIC_*` are the exception: Next.js compiles them into the browser bundle
at **build** time, so they are passed as `--build-arg` and point at the localhost
ports the Services publish.

### Fast rebuilds

- **`.dockerignore`** keeps `node_modules`, `.next`, `.turbo` and the Prisma
  client out of the build context. Without it, every build uploads hundreds of
  megabytes before it starts.
- **A shared dependency layer.** The api, web and worker Dockerfiles copy the
  identical set of workspace manifests, so their `pnpm install` layer is
  byte-identical and Docker caches one install for all three.
- **`-Only <app>`** rebuilds a single image.
- **The migration image is the API's `build` stage**, so it costs almost nothing
  when the API was just built.

### What is not deployed

`apps/voice` (the LiveKit agent) is not part of the local cluster. It needs
LiveKit credentials, which are blank by default. Adding it later is a Deployment
modelled on `33-worker.yaml` — no Service, since it is also an outbound worker.

---

## 9. Troubleshooting

### `Kubernetes cluster reachable` fails / connection refused on :6443

Kubernetes is not running. Docker Desktop → Settings → Kubernetes → **Enable
Kubernetes** → Apply & Restart. Wait for the green "Kubernetes running"
indicator; the first enable takes 5–10 minutes.

### `ImagePullBackOff` or `ErrImagePull`

Kubernetes went looking for the image in a registry. Check that the container
has `imagePullPolicy: IfNotPresent` and that the image exists locally:

```bash
docker images mindos/api
```

If the list is empty, the build did not run — check the build step's output.

### `CrashLoopBackOff`

Read the previous container's log, not the current one:

```bash
python deploy.py logs --app api --previous
```

The usual causes are a missing key in `.env` or a database that is not migrated.

### `http://localhost:3001` does not respond

1. `python deploy.py status` — is the `web` pod ready?
2. Is `kubectl get svc -n mindos-local` showing an `EXTERNAL-IP` of `localhost`?
   If it says `<pending>`, Docker Desktop's LoadBalancer controller is still
   starting.
3. Is something else holding port 3001? A stray `./run.ps1` dev server or
   `docker compose up` will win the port and the cluster will not be reachable.

### The deploy succeeded but I still see the old version

Check the image tag actually changed:

```bash
python deploy.py status
```

The `IMAGE` column shows what each deployment is running. If the tag is the same
as last time (a clean git tree with no commits since), force it:

```bash
python deploy.py --restart
```

### Pods stuck `Pending`

Usually not enough memory. Docker Desktop → Settings → Resources → raise memory
to 6 GB or more. Confirm with:

```bash
kubectl describe pod -n mindos-local -l app=api
```

The Events section names the reason.

### Migration Job fails

```bash
kubectl logs job/mindos-migrate -n mindos-local
```

`prisma migrate deploy` refuses to apply a migration that conflicts with an
existing database. For local work, the simplest fix is a clean database:

```bash
python deploy.py down --all
```

then deploy again.

### Start completely over

```bash
python deploy.py down --all
```

Or, for the nuclear option, Docker Desktop → Settings → Kubernetes → **Reset
Kubernetes Cluster**.

### Reclaiming disk space

Every build creates a new tag, so `mindos/*` images accumulate. List them:

```bash
docker images "mindos/*"
```

Delete every MindOS image except the tag currently deployed (read it from
`python deploy.py status` first):

```bash
docker images "mindos/*" --format "{{.Repository}}:{{.Tag}}" | Select-String -NotMatch "<tag-in-use>" | ForEach-Object { docker rmi $_.ToString() }
```

Docker refuses to remove an image a running container is using, so this is safe
to run against a live cluster. Followed by the usual:

```bash
docker builder prune
```
