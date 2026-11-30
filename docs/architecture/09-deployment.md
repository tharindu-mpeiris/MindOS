# 09 — Deployment Architecture

## Current state

`docker-compose.yml` with Postgres and Redis, plus a Dockerfile for `apps/ai`.
Adequate for development, and it should remain the development path — it is fast
and it works. Everything below is the production target.

## Container strategy

Multi-stage builds, non-root, distroless where practical.

```dockerfile
# apps/api/Dockerfile
FROM node:20-alpine AS base
RUN corepack enable && corepack prepare pnpm@9.12.0 --activate
WORKDIR /app

# ── deps: cached unless a manifest changes ──
FROM base AS deps
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY apps/api/package.json          apps/api/
COPY packages/shared/package.json   packages/shared/
COPY packages/database/package.json packages/database/
COPY packages/config/package.json   packages/config/
RUN pnpm install --frozen-lockfile

# ── build ──
FROM deps AS build
COPY . .
RUN pnpm --filter @mindos/shared build \
 && pnpm --filter @mindos/database build \
 && pnpm --filter @mindos/api build \
 && pnpm deploy --filter @mindos/api --prod /out

# ── runtime ──
FROM node:20-alpine AS runtime
RUN addgroup -S app && adduser -S app -G app
WORKDIR /app
COPY --from=build --chown=app:app /out ./
# Prisma engine must match the runtime platform.
COPY --from=build --chown=app:app /app/packages/database/generated ./node_modules/@mindos/database/generated
USER app
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=3s --start-period=20s \
  CMD node -e "fetch('http://localhost:4000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/main.js"]
```

Two details that bite in a pnpm monorepo: `pnpm deploy` is what produces a
self-contained runtime tree from a workspace, and the generated Prisma client
must be copied explicitly because it lives outside `node_modules`. The existing
build already compiles `@mindos/shared` and `@mindos/database` to `dist/` — that
ordering is preserved here.

The voice worker differs — it needs model weights baked in, not downloaded at
start:

```dockerfile
# apps/voice/Dockerfile
FROM python:3.12-slim AS runtime
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends \
      ffmpeg libsndfile1 && rm -rf /var/lib/apt/lists/*
COPY pyproject.toml ./
RUN pip install --no-cache-dir -e .
COPY app/ ./app/
# Pre-download VAD + turn-detector weights: a cold start that fetches ~100MB
# adds 30s to the first call, which is unacceptable for autoscaling.
RUN python -m app.download_models
RUN useradd -m -u 1001 app && chown -R app:app /app
USER app
CMD ["python", "-m", "app.worker"]
```

## Kubernetes

```mermaid
graph TB
    subgraph ingress["Ingress"]
        ALB["ALB<br/>TLS, WAF"]
        NG["nginx-ingress<br/>sticky sessions"]
    end

    subgraph ns["namespace: mindos"]
        WEB["web<br/>Deployment ×2"]
        API["api<br/>Deployment ×3<br/>HPA 2-10"]
        AI["ai<br/>Deployment ×2<br/>HPA 2-8"]
        VOICE["voice<br/>Deployment ×2<br/>KEDA 1-20"]
        WORK["worker<br/>Deployment ×2<br/>KEDA 1-10"]
    end

    subgraph obs["namespace: observability"]
        OTEL["OTel Collector<br/>DaemonSet"]
        PROM["Prometheus"]
        GRAF["Grafana"]
        LOKI["Loki"]
        JAEG["Jaeger"]
    end

    subgraph aws["AWS managed"]
        RDS[("RDS Postgres 16<br/>Multi-AZ + pgvector")]
        EC[("ElastiCache Redis<br/>cluster mode")]
        S3[("S3")]
        SM["Secrets Manager"]
    end

    LK["LiveKit Cloud<br/>or self-hosted SFU"]

    ALB --> NG --> WEB & API
    API --> AI
    VOICE --> API
    WORK --> AI
    API --> RDS & EC & S3
    WORK --> RDS & EC
    AI --> RDS
    VOICE <--> LK
    WEB -.-> LK

    API & AI & VOICE & WORK --> OTEL
    OTEL --> PROM & LOKI & JAEG
    PROM --> GRAF
    SM -.->|External Secrets| ns
```

### Workload characteristics

Each service has a genuinely different scaling profile, which is the main
argument for keeping them separate:

| Service | Scales on | Replicas | Resources | Notes |
|---|---|---|---|---|
| `web` | RPS | 2–6 | 250m / 512Mi | Stateless, fast start |
| `api` | CPU + RPS | 3–10 | 1 CPU / 1Gi | WebSocket-sticky |
| `ai` | Queue depth + CPU | 2–8 | 2 CPU / 2Gi | Embedding-bound |
| `voice` | **Active sessions** | 1–20 | 1.5 CPU / 2Gi | Long-lived, sticky, KEDA |
| `worker` | **Queue depth** | 1–10 | 1 CPU / 1Gi | KEDA on BullMQ |

### API deployment

```yaml
apiVersion: apps/v1
kind: Deployment
metadata: { name: api, namespace: mindos }
spec:
  replicas: 3
  strategy:
    type: RollingUpdate
    rollingUpdate: { maxSurge: 1, maxUnavailable: 0 }
  template:
    spec:
      serviceAccountName: api
      securityContext:
        runAsNonRoot: true
        runAsUser: 1001
        fsGroup: 1001
      containers:
        - name: api
          image: ghcr.io/mindos/api@sha256:...   # digest, never a tag
          ports: [{ containerPort: 4000 }]
          env:
            - name: NODE_ENV
              value: production
            - name: OTEL_EXPORTER_OTLP_ENDPOINT
              value: http://otel-collector.observability:4318
          envFrom:
            - secretRef: { name: mindos-secrets }
          resources:
            requests: { cpu: 500m, memory: 512Mi }
            limits:   { cpu: "2",  memory: 2Gi }
          startupProbe:
            httpGet: { path: /api/health, port: 4000 }
            failureThreshold: 30
            periodSeconds: 2
          livenessProbe:
            httpGet: { path: /api/health, port: 4000 }
            periodSeconds: 10
            failureThreshold: 3
          readinessProbe:
            httpGet: { path: /api/health/ready, port: 4000 }
            periodSeconds: 5
          lifecycle:
            preStop:
              exec: { command: ["sleep", "15"] }   # drain WS before SIGTERM
          securityContext:
            allowPrivilegeEscalation: false
            readOnlyRootFilesystem: true
            capabilities: { drop: ["ALL"] }
      terminationGracePeriodSeconds: 60
```

`maxUnavailable: 0` plus the `preStop` sleep matters for a WebSocket service. A
pod removed from endpoints still has open sockets; dropping them mid-turn is a
visible failure. The sleep lets the endpoint change propagate before shutdown
begins, and `enableShutdownHooks()` (already called in `main.ts:33`) handles the
rest.

### Voice deployment — the different one

```yaml
spec:
  replicas: 2
  template:
    spec:
      terminationGracePeriodSeconds: 900   # 15 min: never cut a live call
      containers:
        - name: voice
          image: ghcr.io/mindos/voice@sha256:...
          env:
            - name: MAX_CONCURRENT_SESSIONS
              value: "8"
          resources:
            requests: { cpu: "1", memory: 1.5Gi }
            limits:   { cpu: "2", memory: 3Gi }
          lifecycle:
            preStop:
              exec: { command: ["python", "-m", "app.drain"] }
---
apiVersion: keda.sh/v1alpha1
kind: ScaledObject
metadata: { name: voice, namespace: mindos }
spec:
  scaleTargetRef: { name: voice }
  minReplicaCount: 1
  maxReplicaCount: 20
  cooldownPeriod: 900
  triggers:
    - type: prometheus
      metadata:
        serverAddress: http://prometheus.observability:9090
        query: sum(voice_active_sessions)
        threshold: "6"          # scale out before pods reach the 8 cap
```

Scaling a long-lived session worker on CPU is wrong — utilization is low while
waiting on network, and a pod can be at 20% CPU with every session slot full.
Scale on session count.

`drain` marks the worker as unavailable for new dispatch and waits for existing
sessions to end naturally. Combined with a 15-minute grace period, a deploy never
drops a call. This is the reason the voice worker cannot share a deployment with
anything else.

### Worker deployment

```yaml
apiVersion: keda.sh/v1alpha1
kind: ScaledObject
metadata: { name: worker, namespace: mindos }
spec:
  scaleTargetRef: { name: worker }
  minReplicaCount: 1
  maxReplicaCount: 10
  triggers:
    - type: redis
      metadata:
        addressFromEnv: REDIS_HOST
        listName: "bull:document:wait"
        listLength: "20"
    - type: redis
      metadata:
        addressFromEnv: REDIS_HOST
        listName: "bull:memory:wait"
        listLength: "50"
```

Scale to one, not zero. Cold-starting on the first job adds latency to memory
extraction and, more importantly, means a queue can sit unattended if the scaler
misbehaves.

### Network policy — enforcing the trust boundary

Given [08-security.md](08-security.md), this is load-bearing, not defence in
depth:

```yaml
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata: { name: api-ingress, namespace: mindos }
spec:
  podSelector: { matchLabels: { app: api } }
  policyTypes: [Ingress, Egress]
  ingress:
    - from:
        - podSelector: { matchLabels: { app: web } }
        - podSelector: { matchLabels: { app: voice } }
        - namespaceSelector: { matchLabels: { name: ingress-nginx } }
      ports: [{ port: 4000 }]
  egress:
    - to: [{ podSelector: { matchLabels: { app: ai } } }]
    - to: [{ namespaceSelector: { matchLabels: { name: observability } } }]
    - to: [{ ipBlock: { cidr: 0.0.0.0/0, except: [10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16] } }]
      ports: [{ port: 443 }]     # Gemini, LiveKit, RDS/ElastiCache via VPC endpoints
```

The egress rule is the exfiltration control from
[08-security.md](08-security.md#mitigations): outbound HTTPS to the internet but
no lateral movement into private ranges.

## AWS services

| Need | Service | Configuration |
|---|---|---|
| Kubernetes | EKS 1.30+ | Managed node groups; Fargate unsuitable for voice (no session affinity control) |
| Database | RDS Postgres 16 | Multi-AZ, `pgvector` extension, gp3, PITR 7 days |
| Cache/queue | ElastiCache Redis 7 | Cluster mode, Multi-AZ, encryption in transit + at rest |
| Objects | S3 | Versioning, SSE-KMS, lifecycle rules for recordings |
| Secrets | Secrets Manager | External Secrets Operator sync |
| Registry | ECR | Immutable tags, scan on push |
| CDN | CloudFront | Fronts `web` static assets |
| DNS | Route 53 | |
| Certificates | ACM | |
| Media | **LiveKit Cloud** | See below |

### LiveKit: Cloud vs self-hosted

| | Cloud | Self-hosted on EKS |
|---|---|---|
| Ops burden | None | High — SFU, TURN, Redis, autoscaling |
| Global edge | Included | Build it yourself |
| Cost at low volume | Higher | Lower |
| Cost at high volume | Lower per-minute crossover | Instance + bandwidth |
| Data residency | Vendor-controlled | Full control |

**Recommendation: LiveKit Cloud.** Media servers are genuinely hard to operate —
TURN relay behavior, NAT traversal, and regional latency are all specialist
work, and getting them wrong shows up directly as call quality. Revisit if data
residency requires it or if volume makes self-hosting clearly cheaper.

### RDS sizing

Start `db.r6g.xlarge` (4 vCPU, 32GB). The driver is `pgvector` HNSW index
memory — the index should fit in `shared_buffers` or every retrieval hits disk
and the latency budget in [05](05-voice.md#latency-budget) is blown.

```
shared_buffers          = 8GB
effective_cache_size    = 24GB
maintenance_work_mem    = 2GB    # HNSW build
max_connections         = 200    # with PgBouncer in front
hnsw.ef_search          = 64     # recall/latency knob
```

PgBouncer in transaction mode is required. Prisma opens a connection per
instance, and API replicas plus workers plus the AI service will exhaust
`max_connections` quickly without pooling.

## Terraform

```
infra/terraform/
├── modules/
│   ├── network/         # VPC, subnets, NAT, VPC endpoints
│   ├── eks/             # cluster, node groups, IRSA, addons
│   ├── rds/             # Postgres, params, subnet group, secrets
│   ├── elasticache/     # Redis cluster
│   ├── s3/              # buckets, lifecycle, policies
│   ├── observability/   # AMP, AMG, log groups
│   └── secrets/         # Secrets Manager entries
├── envs/
│   ├── dev/    main.tf terraform.tfvars backend.tf
│   ├── staging/
│   └── prod/
└── global/              # Route53, ACM, ECR, OIDC provider for GH Actions
```

Conventions:

- **S3 backend with DynamoDB locking**, one state file per environment. Never a
  shared state file — a `terraform apply` against dev must not be able to touch
  prod.
- Environments differ only in `terraform.tfvars`. If they diverge structurally,
  staging stops predicting prod, which is the entire point of having it.
- Kubernetes workloads are **not** in Terraform. Terraform owns infrastructure;
  Helm/Kustomize owns applications. Mixing them means a manifest change requires
  a `terraform apply`, and rollbacks become slow and risky.
- IRSA for pod IAM. No static AWS credentials in the cluster.

## Observability

The stack the brief specifies, wired end to end.

```mermaid
graph LR
    subgraph apps["Services"]
        A["api"] & B["voice"] & C["ai"] & D["worker"]
    end
    OTEL["OTel Collector<br/>DaemonSet"]
    A & B & C & D -->|OTLP| OTEL
    OTEL -->|traces| JAEG["Jaeger"]
    OTEL -->|metrics| PROM["Prometheus"]
    OTEL -->|logs| LOKI["Loki"]
    PROM & LOKI & JAEG --> GRAF["Grafana"]
    PROM --> AM["Alertmanager"]
```

**Trace context propagation is the point.** A voice turn spans the worker, the
API, the AI service, and the model provider. W3C `traceparent` must flow across
every hop — including the internal HTTP calls — or the traces fragment into four
useless pieces. Instrument this at the HTTP client layer once rather than per
call site.

```ts
// core/telemetry/otel.ts
const sdk = new NodeSDK({
  resource: new Resource({
    [SEMRESATTRS_SERVICE_NAME]: 'mindos-api',
    [SEMRESATTRS_SERVICE_VERSION]: process.env.APP_VERSION,
    [SEMRESATTRS_DEPLOYMENT_ENVIRONMENT]: process.env.NODE_ENV,
  }),
  traceExporter: new OTLPTraceExporter(),
  instrumentations: [
    getNodeAutoInstrumentations({
      '@opentelemetry/instrumentation-fs': { enabled: false },  // noise
    }),
    new PrismaInstrumentation(),
    new IORedisInstrumentation(),
  ],
  sampler: new ParentBasedSampler({
    root: new TraceIdRatioBasedSampler(process.env.NODE_ENV === 'production' ? 0.1 : 1.0),
  }),
});
```

Sample at 10% in production, but **always sample turns that failed, were
interrupted, or exceeded the latency budget** via a tail sampler in the
collector. Those are the only traces anyone actually opens, and losing 90% of
them to head sampling defeats the purpose.

### Dashboards

| Dashboard | Panels |
|---|---|
| **Voice quality** | first-audio p50/p95, TTFT, interruption rate, failover count, active sessions |
| **Agent health** | turns/min by status, tool error rate by tool, iterations per turn, handoff rate |
| **RAG** | retrieval latency, hit rate, chunks per turn, embedding queue depth |
| **Cost** | tokens/hour, spend/day by model, cache hit ratio, cost per turn |
| **Infrastructure** | pod CPU/memory, RDS connections + replication lag, Redis memory, queue depth |

### Alerts

| Alert | Condition | Severity |
|---|---|---|
| Voice latency degraded | p95 first-audio > 1.5s for 5m | page |
| Turn failure rate | > 5% for 5m | page |
| Tool circuit open | any breaker open > 10m | warn |
| Queue backing up | depth > 500 for 10m | warn |
| DB connections | > 80% of max | warn |
| Spend ceiling | > 80% of daily budget | warn |
| Pod crash loop | any restart > 3 in 15m | page |

## Scaling strategy

| Bottleneck | First symptom | Response |
|---|---|---|
| Concurrent calls | Sessions queued for a worker | KEDA scales `voice` |
| Retrieval latency | `context.build` p95 climbs | Increase RDS memory; tune `hnsw.ef_search`; add a read replica |
| Model rate limits | 429s in turn traces | Provisioned throughput; request-level queuing |
| Queue depth | Memory extraction lagging | KEDA scales `worker` |
| WS connections | API memory growth | Scale `api`; verify Redis adapter is active |
| Ingestion backlog | Documents stuck `PROCESSING` | Scale `ai` and `worker` together |

The realistic first bottleneck for a voice product is **model provider rate
limits**, not compute. Plan for provisioned throughput before optimizing pods.

## Environments

| | dev | staging | prod |
|---|---|---|---|
| Infra | docker-compose | EKS, single AZ | EKS, Multi-AZ |
| Database | container | RDS single-AZ | RDS Multi-AZ + PITR |
| LiveKit | Cloud dev project | Cloud | Cloud |
| Model | `gemini-2.5-flash` free tier | same as prod | paid tier |
| Observability | console | full stack | full stack + alerting |
| Data | seeded | anonymized | real |

Keep `docker-compose.yml` as the dev path. Requiring a cluster to develop
against is a real productivity tax, and the current setup is one of the better
parts of the repo.
