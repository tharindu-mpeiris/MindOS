# 12 — Migration Plan & Production Readiness

## Sequencing principle

Order by **risk retired per unit of work**, not by architectural tidiness. The
voice pipeline is the highest-risk, highest-value change and it depends on the
agent runtime, so the runtime comes first even though it is less visible.

Two rules hold throughout:

- **The app stays runnable after every phase.** No phase leaves `main` broken.
- **Old and new paths coexist behind flags** until the new one is proven, then
  the old one is deleted in its own commit.

```mermaid
gantt
    dateFormat X
    axisFormat %s
    section Foundation
    P0 Docs + hygiene       :p0, 0, 1
    P1 Data model           :p1, after p0, 2
    P2 Observability        :p2, after p0, 2
    section Runtime
    P3 Agent runtime        :p3, after p1, 3
    P4 Memory + RAG         :p4, after p3, 2
    P5 Tool registry        :p5, after p3, 2
    section Voice
    P6 LiveKit transport    :p6, after p5, 3
    P7 Barge-in + latency   :p7, after p6, 2
    section Platform
    P8 Frontend data layer  :p8, after p1, 2
    P9 Workers + queues     :p9, after p4, 1
    P10 Deploy + CI/CD      :p10, after p2, 3
```

---

## Phase 0 — Documentation and hygiene

Small, but it removes active misinformation. Every phase after this depends on
people trusting the docs.

- [ ] Correct `README.md`: no LangGraph, no Vercel AI SDK, no shadcn/ui; update
      the milestone checkboxes to reflect that backend and AI have working code
- [ ] Correct `docs/ARCHITECTURE.md` §5 — agents are a NestJS tool loop, not
      LangGraph state machines
- [ ] Audit `.env.example` for real values; confirm `.env` is not in history
      (`git log --all -- .env`)
- [ ] Add `zod` validation to every WebSocket handler —
      `agent.gateway.ts:47` currently type-asserts its payload
- [ ] Pin `GEMINI_CHAT_MODEL` default to `gemini-2.5-flash`

**Verification:** a new contributor can follow the README and reach a working
system without discovering a claim that is untrue.

---

## Phase 1 — Data model

Additive only. No behavior change.

- [ ] Add `AgentSession`, `AgentTurn`, `ToolExecution`, `VoiceSession`,
      `Document`, `AuditLog`, `Credential`, `TurnMetric`
- [ ] Extend `Agent` (`kind`, `promptId`, `promptVersion`, `voiceConfig`,
      `handoffTargets`), `Memory` (`decayScore`, `confidence`, `supersededById`),
      `Embedding` (`DOCUMENT` owner)
- [ ] Raw-SQL migration for partial unique indexes and the trigram index
      ([06](06-data-model.md#indexes-requiring-raw-sql))
- [ ] Keep `AgentRun` — untouched, still written

**Verification:** `prisma migrate deploy` on a copy of production data;
existing endpoints unchanged; `EXPLAIN` confirms the new indexes are used.

**Rollback:** additive migrations are safe to leave in place. No down-migration.

---

## Phase 2 — Observability

Deliberately early. Everything after this is a latency change, and you cannot
tune what you cannot measure. Doing this last is the most common sequencing
mistake in a project like this.

- [ ] OpenTelemetry SDK in `apps/api`, `apps/ai`
- [ ] W3C trace context propagation across all internal HTTP hops
- [ ] Prometheus metrics endpoint + the domain metrics from
      [11](11-standards.md#monitoring-metrics)
- [ ] pino redaction paths configured **before** any PII reaches an aggregator
- [ ] Grafana dashboards: voice quality, agent health, cost
- [ ] Baseline the current system so improvement is measurable

**Verification:** a text turn produces one continuous trace spanning
api → ai → model, and the baseline latency numbers are recorded.

---

## Phase 3 — Agent runtime

Replaces `voice-agent.service.ts`. The core of the work.

- [ ] `TurnState` machine with enforced transitions
- [ ] `AgentTurn` persistence with the full timing breakdown
- [ ] `AbortSignal` threaded through model calls, tool execution, and HTTP clients
- [ ] Prompt registry with versioned templates; migrate the hardcoded
      `SYSTEM_PROMPT`
- [ ] Structured tool errors returned to the model instead of thrown
- [ ] Retry policies, circuit breakers, turn deadline
- [ ] Flag `AGENT_RUNTIME_V2`; both paths coexist

**Verification:** deterministic tool-loop tests pass
([11](11-standards.md#agent-specific-testing)); a turn under the new runtime
produces an `AgentTurn` row with populated timings; cancellation is observable in
a test.

**Rollback:** flag off.

---

## Phase 4 — Memory and RAG

The `Memory` table has existed since the initial schema and nothing has ever
read it. This phase makes it real.

- [ ] `memory` module: working (Redis), short-term (rolling summary),
      long-term (pgvector)
- [ ] Decay-blended ranking (`MemoryRankingService`)
- [ ] Async extraction worker with dedup at cosine > 0.92 and supersede-on-correction
- [ ] `rag` module wrapping `apps/ai`; hybrid retrieval with RRF
- [ ] Parallel context builder with a token budgeter
- [ ] Provenance recorded on the turn (`retrievedMemoryIds`, `retrievedChunkIds`)

**Verification:** context build p95 < 120ms; a fact stated in one session is
retrieved in the next; a correction supersedes rather than duplicating.

---

## Phase 5 — Tool registry

- [ ] Unified `ToolDescriptor` across builtin / MCP / HTTP
- [ ] Side-effect classification on every tool
- [ ] Confirmation gate for `WRITE` / `EXTERNAL`, with readback
- [ ] Idempotency keys; unique index enforcement
- [ ] Per-tool circuit breakers; unavailable tools dropped from the schema
- [ ] `ToolExecution` persistence
- [ ] Migrate `builtin-tools.service.ts` and the MCP hub onto the registry

**Verification:** an `EXTERNAL` tool cannot execute without confirmation — assert
this in a test, since it is a security boundary
([08](08-security.md#mitigations)); a tripped breaker removes the tool from the
model's schema.

---

## Phase 6 — LiveKit transport

The visible change. Nothing before this is user-facing.

- [ ] `apps/voice` service: worker, agent session, LLM bridge
- [ ] `voice` module in `apps/api`: session lifecycle, token minting, internal
      endpoints
- [ ] Streaming STT with interim results surfaced to the UI
- [ ] Streaming TTS, sentence-chunked
- [ ] Silero VAD + semantic turn detection
- [ ] LiveKit client in `apps/web`; `features/voice/`
- [ ] Session state in Redis, keyed by `voiceSessionId`
- [ ] Provider failover, primary → secondary

Run in parallel with the existing Web Speech path behind a flag. Do not delete
`use-voice-agent.ts` until parity is demonstrated.

**Verification:** a full voice conversation completes in Safari and on mobile —
neither of which works today; a killed worker mid-session is recovered by a
replacement joining the same room.

---

## Phase 7 — Barge-in and latency

Where the product becomes conversational rather than transactional.

- [ ] Interrupt path: cancel TTS, flush egress, abort LLM stream
- [ ] Spoken-duration measurement from playback position, not synthesis progress
- [ ] Response truncation to spoken audio, persisted as `INTERRUPTED`
- [ ] Backchannel filtering ("mhm", "yeah")
- [ ] Speculative context prefetch on stable partials
- [ ] Prompt caching for system + tool schemas
- [ ] Filler phrases on tools exceeding 600ms

**Verification:** p95 first audio < 1.2s; interrupting mid-sentence stops audio
in < 200ms; the persisted response matches what was heard — assert this
explicitly, it is the failure mode that corrupts subsequent turns.

---

## Phase 8 — Frontend data layer

Independent of the voice work; can run in parallel from Phase 1.

- [ ] TanStack Query + `QueryProvider`; centralized query keys
- [ ] Port `use-mcp-servers.ts`, then `use-chats.ts`, then `use-graph-store.ts`
- [ ] Zustand for ephemeral state (mic level, panel state)
- [ ] React Hook Form + zod resolver on the MCP and agent forms
- [ ] `features/` boundaries + the ESLint import rules
- [ ] rAF-batched token rendering
- [ ] Connection-state UI (reconnecting, failed)

**Verification:** no duplicate in-flight requests; a socket disconnect is
visible in the UI; components under `components/` contain no I/O.

---

## Phase 9 — Workers and queues

- [ ] `apps/worker` with the BullMQ queues from [03](03-backend.md#queues-and-workers)
- [ ] Move document ingestion off the request path
- [ ] Memory extraction, session summarization, graph extraction, analytics rollup
- [ ] Nightly maintenance: memory decay, retention pruning
- [ ] Dead-letter table + alerting

**Verification:** a 200-page PDF uploads without blocking; a failed job lands in
`failed_jobs` and fires an alert rather than disappearing.

---

## Phase 10 — Deployment and CI/CD

- [ ] Dockerfiles for all five services
- [ ] Terraform modules; dev → staging → prod
- [ ] Helm chart; `NetworkPolicy` enforcing the trust boundary
- [ ] KEDA scalers for `voice` and `worker`
- [ ] GitHub Actions: CI, security, build, deploy
- [ ] Observability stack in-cluster
- [ ] Smoke tests + automatic rollback

**Verification:** a deploy completes with zero dropped voice sessions; a
deliberately broken build is caught and rolled back automatically; the API is
unreachable from outside the VPC — verify this directly, it is the single
control the entire security model rests on.

---

## Production readiness checklist

### Architecture

- [ ] Every voice-path dependency has a defined fallback ([01](01-system.md#failure-modes-and-degradation))
- [ ] No external calls inside database transactions
- [ ] `AbortSignal` reaches every await in the turn path
- [ ] Session state in Redis, never in worker memory
- [ ] Voice worker has no database credentials

### Data

- [ ] Migrations are expand-only; a rolled-back deploy works against the new schema
- [ ] `CREATE INDEX CONCURRENTLY` for anything on a populated table
- [ ] Partial unique indexes enforce single-active-session and single-MCP-default
- [ ] PgBouncer in front of RDS; pool sized correctly
- [ ] PITR enabled; **restore tested**, not merely configured
- [ ] Retention jobs running and verified

### Reliability

- [ ] Liveness, readiness, and startup probes on every deployment
- [ ] Readiness distinguishes required from optional dependencies
- [ ] Graceful shutdown: 15s drain on `api`, 15min on `voice`
- [ ] `maxUnavailable: 0` on WebSocket-bearing deployments
- [ ] Circuit breakers on every external dependency
- [ ] Retries bounded by the turn deadline, with jitter
- [ ] Idempotency keys on all non-idempotent tools
- [ ] Dead-letter handling with alerts

### Performance

- [ ] Voice first-audio p95 < 1.2s, sustained over a week
- [ ] Context build p95 < 120ms
- [ ] RAG retrieval p95 < 150ms
- [ ] HNSW index fits in `shared_buffers`
- [ ] Prompt caching active; cache hit ratio monitored
- [ ] Load tested at 3× expected peak concurrent sessions

### Security

- [ ] **API unreachable from the public internet — verified from outside the VPC**
- [ ] `NetworkPolicy` restricts ingress to `web` and `voice` only
- [ ] Egress policy blocks private-range lateral movement
- [ ] All secrets in Secrets Manager; none in the repo or manifests
- [ ] gitleaks clean across full history
- [ ] Credentials envelope-encrypted with KMS
- [ ] `EXTERNAL` tools cannot execute without confirmation — enforced in tests
- [ ] Retrieved content delimited and labelled untrusted in the prompt
- [ ] Log redaction verified against a real log sample
- [ ] Recording opt-in, indicated in the UI, expiring on schedule
- [ ] Zero-retention agreements with model, STT, and TTS providers
- [ ] Container images scanned, signed, referenced by digest

### Observability

- [ ] Traces span worker → api → ai → model, unbroken
- [ ] Tail sampling retains all failed, interrupted, and slow turns
- [ ] Dashboards: voice quality, agent health, RAG, cost, infrastructure
- [ ] Alerts wired to a real destination, with runbook links
- [ ] SLOs defined with burn-rate alerting
- [ ] `traceId` returned in every error response
- [ ] Daily spend ceiling enforced, alerting at 80%

### Operations

- [ ] Runbooks: voice degradation, model outage, queue backlog, DB failover
- [ ] Rollback tested under load, not just in a quiet window
- [ ] On-call rotation and escalation defined
- [ ] Restore-from-backup rehearsed end to end
- [ ] Dependency update cadence agreed
- [ ] Cost model understood: per-turn and per-voice-minute

---

## Risk register

| Risk | Impact | Mitigation |
|---|---|---|
| Voice latency misses target | Product feels broken | Semantic turn detection + prefetch + sentence-chunked TTS; measure from Phase 2 |
| Barge-in truncation bug | Conversation desynchronizes, very hard to debug | Explicit test asserting persisted text equals spoken text |
| Prompt injection via ingested documents | Unauthorized side effects | Confirmation gate is the real control; delimiting is secondary |
| Model provider rate limits | Turns fail under load | Provisioned throughput; request queuing; fallback model |
| pgvector latency at scale | RAG blows the budget | Right-size RDS memory; tune `ef_search`; consider a dedicated vector store only if this actually fails |
| Cost overrun from agent loops | Real money, quietly | Iteration caps, turn deadlines, daily spend ceiling |
| Scope drift back toward multi-tenancy | Large unplanned rework | `userId` scoping preserved; the seam is documented in [08](08-security.md#if-authentication-is-ever-enabled) |
| Voice worker as a new operational burden | Ops load | LiveKit Cloud for media; keep the worker logic thin |

---

## Explicitly deferred

Recorded so they are decisions rather than oversights:

| Deferred | Why | Revisit when |
|---|---|---|
| Authentication | Single-user by design; schema seam preserved | The API needs to leave the trusted network |
| Multi-tenancy | No second user | A second user exists |
| RBAC / permissions | Nothing to authorize | Auth is enabled |
| Billing | Not a product | Ever becomes one |
| Full CQRS | Ceremony without payoff at this scale | Read/write models genuinely diverge beyond conversation history and analytics |
| Self-hosted LiveKit | Ops cost exceeds benefit | Data residency requires it, or volume makes it cheaper |
| Dedicated vector database | pgvector is sufficient and already integrated | pgvector demonstrably misses the retrieval budget |
| Speech-to-speech as default | Tool- and citation-heavy workload needs exact transcripts | A low-tool, latency-critical agent profile is wanted — the strategy hook already exists |
