# MindOS Live Agent — Architecture

Implementation-ready design for evolving MindOS from its current state (browser
Web Speech + a single tool-calling loop) into a production-grade **live
conversational AI agent platform**.

## Scope decisions

Two constraints shape everything in these documents:

1. **Retrofit in place.** `apps/api`, `apps/web`, `apps/ai` and the existing
   Prisma schema are evolved, not replaced. The Atomic Design tree, the Clean
   Architecture module layout, the MCP tool hub, and the pgvector RAG pipeline
   are all kept.
2. **Single-user mode stays.** Authentication remains disabled. Every row stays
   scoped by `userId` and every repository keeps filtering on it — that is the
   forward-compatible seam if tenancy is ever needed, but no `Organization`
   model, OAuth2 flow, or RBAC layer is introduced. See
   [08-security.md](08-security.md) for the trust model this implies and the
   deployment constraint it creates.

## Documents

| # | Document | Covers |
|---|---|---|
| 01 | [System architecture](01-system.md) | Services, responsibilities, request/voice/data flow |
| 02 | [Frontend](02-frontend.md) | Next.js structure, Atomic Design, state, streaming UI |
| 03 | [Backend](03-backend.md) | NestJS modules, Clean Arch, events, queues, workers |
| 04 | [Agent runtime](04-agent-runtime.md) | Agent loop, state machine, tool registry, multi-agent, recovery |
| 05 | [Voice](05-voice.md) | LiveKit pipeline, latency budget, barge-in, sessions |
| 06 | [Data model](06-data-model.md) | Full Prisma schema, indexes, retention |
| 07 | [API contracts](07-api-contracts.md) | REST + WebSocket events with examples |
| 08 | [Security](08-security.md) | Single-user trust model, secrets, PII, audit |
| 09 | [Deployment](09-deployment.md) | Docker, Kubernetes, AWS, Terraform, scaling |
| 10 | [CI/CD](10-cicd.md) | GitHub Actions pipeline |
| 11 | [Engineering standards](11-standards.md) | Conventions, testing, logging, caching, metrics |
| 12 | [Migration & readiness](12-migration-and-readiness.md) | Phased plan, production checklist |

## Where the codebase actually is

Verified against source, not against the README. This matters because
[the repo README](../../README.md) and [docs/ARCHITECTURE.md](../ARCHITECTURE.md)
both describe capabilities that are not implemented.

### Present and sound — keep

| Capability | Location | Note |
|---|---|---|
| Atomic Design component tree | `apps/web/src/components/` | Rigorous: atoms → molecules → organisms → templates → pages. Best asset in the repo. |
| Clean Architecture verticals | `apps/api/src/modules/{chat,mcp}/` | `domain/` + `application/` + `infrastructure/` with real ports. |
| MCP tool hub | `apps/api/src/modules/mcp/` | Real stdio / SSE / HTTP transports, connection probe, per-user servers. |
| pgvector RAG | `apps/ai/app/services/rag.py` | Chunk → embed → HNSW cosine KNN, user-scoped. |
| Polymorphic embeddings | `packages/database/prisma/schema.prisma` | `ownerType` + `ownerId`, one ANN index for notes/files/memories. |
| Shared zod contracts | `packages/shared/src/contracts/` | Single source of truth across web/api. |

### Missing — the actual work

| Gap | Current state | Target | Doc |
|---|---|---|---|
| Real-time transport | Browser Web Speech API, one-shot final transcript over Socket.IO | LiveKit WebRTC room, agent as participant | [05](05-voice.md) |
| Streaming STT | `webkitSpeechRecognition`, Chrome-only, no partials to server | Streaming STT with interim results server-side | [05](05-voice.md) |
| TTS | `window.speechSynthesis` | Streaming TTS, sentence-chunked, cancellable | [05](05-voice.md) |
| VAD / turn detection | None — relies on browser `isFinal` | Silero VAD + semantic turn detector | [05](05-voice.md) |
| Barge-in | None. Agent talks over the user. | Full interrupt: cancel LLM, flush TTS, truncate history to spoken audio | [05](05-voice.md) |
| Agent runtime | `for` loop, `MAX_TOOL_ITERATIONS = 5`, no persistence ([voice-agent.service.ts:68](../../apps/api/src/modules/agent/voice-agent.service.ts)) | Explicit state machine, persisted turns, cancellation, recovery | [04](04-agent-runtime.md) |
| Tool safety | Every tool auto-executes | Side-effect classification, confirmation for writes, idempotency, circuit breakers | [04](04-agent-runtime.md) |
| Memory | `Memory` table exists; **no module reads or writes it** | Working / short-term / long-term tiers with decay-ranked retrieval | [04](04-agent-runtime.md) |
| Multi-agent | Single hardcoded system prompt | Supervisor + specialists, handoff as a tool | [04](04-agent-runtime.md) |
| Background work | None | BullMQ workers for ingestion, memory consolidation, summarization | [03](03-backend.md) |
| Client data layer | Hand-rolled `useState` + `fetch` hooks | TanStack Query (server state) + Zustand (session state) | [02](02-frontend.md) |
| Forms | Hand-rolled | React Hook Form + zod resolver against `@mindos/shared` | [02](02-frontend.md) |
| Observability | pino logs only | OpenTelemetry traces, Prometheus metrics, Grafana, Loki, Jaeger | [09](09-deployment.md) |
| Deployment | `docker-compose.yml` only | Kubernetes + AWS + Terraform | [09](09-deployment.md) |
| CI/CD | None — no `.github/` | Full pipeline | [10](10-cicd.md) |

### Documentation drift to fix

- `README.md` and `docs/ARCHITECTURE.md` claim **LangGraph agents** in the AI
  service. `apps/ai/app/main.py` exposes only `/health`, `/ingest`, `/search`,
  `/chat`. No agent graph exists.
- `README.md` claims **Vercel AI SDK** on the web client. Not in
  `apps/web/package.json`; streaming is hand-rolled over Socket.IO.
- `README.md` lists **shadcn/ui**. The atoms are hand-written on Radix `Slot` +
  CVA. This is fine — arguably better — but should be described accurately.
- `README.md` build-order milestones show backend and AI as `⬜ not started`
  while both have substantial working code.

Correcting these is Phase 0 in [12-migration-and-readiness.md](12-migration-and-readiness.md).

## Implementation status

Updated as phases land. Keep this honest — the drift described above is what
happens when it is not.

**138 TypeScript tests + 15 Python tests passing.** `pnpm typecheck`,
`pnpm test` and `pnpm lint` are all green across every workspace package, with
zero suppressions: the Clean Architecture dependency rule is enforced as an
ESLint `error` in `apps/api` and the Atomic Design I/O boundary as an `error`
in `apps/web`.

| Phase | Status | Evidence |
|---|---|---|
| 0 — Docs & hygiene | ✅ Done | README/ARCHITECTURE corrected; WS payloads validated via `core/ws/ws-validate.ts`; LiveKit env is all-or-nothing |
| 1 — Data model | ✅ Done | Migration `20260721100000` applied; 8 new tables + 4 raw-SQL indexes verified in Postgres; partial unique index rejects a second active session (`P2002`) |
| 2 — Observability | ✅ Done | OTel starts before `AppModule`; 15 domain metrics at `/api/metrics`; pino redaction; `traceId` on error responses |
| 3 — Agent runtime | ✅ Done | State machine, `AbortSignal` throughout, turn deadline, retry w/ full jitter, circuit breakers, versioned prompt registry, full turn persistence |
| 4 — Memory & RAG | ✅ Done | Ranking, dedup/supersede, working memory, token budgeter, parallel context builder, extraction worker. The `Memory` table is finally read and written |
| 5 — Tool registry | ✅ Done | Side-effect classification enforced; `add_concept`/`remember_relationship` reclassified `WRITE`; confirmation gate fails closed |
| 6 — LiveKit voice | ✅ Done | `voice` module, LiveKit adapter, internal worker API, `apps/voice` worker. Degrades cleanly to 503 when unconfigured |
| 7 — Barge-in | ✅ Done | Interrupt path, backchannel filtering, playback-position tracking, response truncation — tested both sides |
| 8 — Frontend data layer | ✅ Done | TanStack Query + Zustand + `features/` boundaries enforced by ESLint. `mcp`, `graph` and `chat` all migrated to containers. `components/` is I/O-free; web lints clean |
| 9 — Workers & queues | ✅ Done | `apps/worker` with 6 BullMQ queues; memory extraction, analytics rollup, retention. Verified enqueue → consume → complete against real Redis |
| 10 — Deploy & CI/CD | 🟡 Written, unvalidated | CI + security workflows; Dockerfiles for api, voice, worker; K8s manifests incl. the load-bearing `NetworkPolicy` and KEDA scalers; Terraform modules + staging/prod envs. **No `terraform` binary or AWS account here — none of the infra has been `validate`d, `plan`ned or applied.** See [infra/README.md](../../infra/README.md) |

### Safety controls now enforced

The gap flagged after Phase 3 is closed. `GET /api/tools` reports:

```json
{"name":"add_concept","sideEffect":"WRITE","requiresConfirmation":true}
{"name":"search_knowledge","sideEffect":"READ","requiresConfirmation":false}
```

`requiresConfirmation()` forces the gate on every `WRITE`/`EXTERNAL` tool
regardless of what a descriptor declares, so a tool author cannot opt out. The
gate fails closed: timeout, disconnect, barge-in and unknown-execution-id all
resolve to *declined*.

### Still unwired

`AgentGateway` (`agent:ask`) still calls the original `VoiceAgentService`. The
LiveKit path uses `TurnRuntimeService` via the internal API; the legacy browser
Web Speech path does not. Both coexist deliberately — delete
`voice-agent.service.ts` only once the LiveKit path has been exercised against
a real LiveKit project.

**Voice has not been tested against a live LiveKit server.** `LIVEKIT_*` is
unset in this environment, so the verified behaviour is the degradation path
(clean 503), not a real call.

## Guiding principles

- **NestJS is the single writer.** Postgres is written only by `apps/api`. The
  AI and voice services are stateless compute that call back in. This keeps
  domain invariants in one place and is the reason the voice worker does not get
  its own database connection.
- **The turn is the unit of work.** Every user utterance produces exactly one
  `AgentTurn` row with a full trace. Everything — latency budgets, retries,
  cancellation, billing, debugging — is anchored to it.
- **Latency is a feature, not an optimization.** Every design choice in
  [05](05-voice.md) is justified against a p95 first-audio budget of 1.2s.
- **Degrade, never hang.** Any component in the voice path can fail; each has a
  defined fallback that keeps the conversation alive.
