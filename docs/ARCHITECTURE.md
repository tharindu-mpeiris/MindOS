# MindOS — Architecture

> **Scope:** this document describes the system **as it is built today**.
> For the target live-agent platform (LiveKit voice, persisted agent runtime,
> memory tiers, Kubernetes deployment) and the phased migration plan, see
> [`docs/architecture/`](architecture/README.md).

## 1. System overview

MindOS is a three-service system behind one web client, sharing a single
Postgres (pgvector) database and Redis.

```
                    ┌─────────────────────────────┐
                    │        Web (Next.js)         │
                    │  RSC + Vercel AI SDK client   │
                    │  Command palette, features    │
                    └───────────┬─────────────────┘
                        REST / WebSocket (Socket.IO)
                                │
                    ┌───────────▼─────────────────┐
                    │        API (NestJS)          │
                    │  Domain modules (no auth)     │
                    │  Clean Arch + DDD, Prisma     │
                    └─────┬───────────────┬────────┘
                          │               │  HTTP (internal token)
              Prisma      │               │
                          ▼               ▼
                 ┌────────────────┐  ┌────────────────────┐
                 │  Postgres +    │  │   AI (FastAPI)      │
                 │   pgvector     │◄─┤  embeddings,        │
                 │   + Redis      │  │  chunking, vector   │
                 └────────────────┘  │  retrieval          │
                                     └────────────────────┘
```

**Why this split**

- **API (NestJS)** owns persistence and the domain model. It is the single
  writer to the database. Everything the browser touches goes through here.
  It runs in **single-user mode**: authentication is disabled and every request
  is attributed to one local user provisioned at boot.
- **AI (FastAPI)** owns model-heavy, Python-native work: chunking, embeddings,
  and pgvector retrieval (`/ingest`, `/search`, `/chat`). It is stateless and
  horizontally scalable, called by the API over an internal-token-protected HTTP
  boundary. PDF/OCR/audio parsing is planned but not yet implemented.
- **Web (Next.js)** is a thin, premium client. Streaming chat and realtime
  updates both run over Socket.IO.

## 2. Backend design (Clean Architecture + DDD)

Each feature is a **vertical module** under `apps/api/src/modules/<feature>`:

```
modules/notes/
├── domain/            # entities, value objects, domain errors (framework-free)
├── application/       # use-cases (services), ports (interfaces), DTOs
├── infrastructure/    # Prisma repository implementing the port
└── notes.module.ts    # Nest wiring; controller (REST) + gateway (WS)
```

- **Dependency rule** — `domain` depends on nothing; `application` depends on
  `domain` + ports; `infrastructure` implements ports. Controllers are thin.
- **Ports & adapters** — e.g. `EmbeddingPort` is implemented by an adapter that
  calls the AI service, so the domain never imports HTTP.
- **Cross-cutting** — a `core/` module provides config, logging (pino),
  the Prisma service, the global exception filter, validation pipe, and guards.

## 3. Data model

See [`packages/database/prisma/schema.prisma`](../packages/database/prisma/schema.prisma).
Highlights:

- Every user-owned row carries `userId`; repositories always scope by it. In
  single-user mode that id is always the local user's.
- `Embedding` is a polymorphic vector table (`ownerType` + `ownerId`) so notes,
  files, and memories share one ANN index (`hnsw`, cosine).
- `Session/Account/Verification` tables remain in the schema but are unused
  while auth is disabled; `users` still holds the single local user row.

## 4. RAG pipeline

1. **Ingest** — on note save / file ready, API calls AI `/ingest` → chunk
   (1000/200 overlap) → embed (`gemini-embedding-001`, 768-dim) → upsert `embeddings`.
2. **Retrieve** — chat/search calls AI `/search` → embed query → pgvector
   cosine KNN (+ optional trigram hybrid) → top-K chunks scoped by `userId`.
3. **Generate** — API composes system prompt + retrieved context + long-term
   memory, streams completion back to the browser, and persists the message with
   citations in `metadata`.

## 5. Agents

Agents run **in the API**, not the AI service. `VoiceAgentService`
(`apps/api/src/modules/agent/voice-agent.service.ts`) executes a bounded
tool-calling loop against the Gemini generateContent API: call the model,
execute any returned tool calls through the MCP hub, feed results back, repeat
up to `MAX_TOOL_ITERATIONS` (5), then return a final spoken answer.

Steps (`tool_call → tool_result`) stream to the client over the `/agent`
WebSocket namespace. Tools resolve through `McpService`, which exposes builtin
capabilities and user-registered MCP servers under one descriptor format.

Known gaps: turns are not persisted (`agent_runs` is unused by this path), the
loop cannot be cancelled, and every tool executes without a confirmation step
regardless of side effects. The replacement runtime is designed in
[`docs/architecture/04-agent-runtime.md`](architecture/04-agent-runtime.md).

## 6. Security

- **No authentication.** Every route and socket runs as the local user, so the
  API must not be exposed beyond a trusted network.
- Row-level ownership enforced in repositories.
- Internal service token on API↔AI calls; the AI service is never exposed
  publicly.
- Input validation via zod contracts (`@mindos/shared`) + Nest `ValidationPipe`.
- File uploads: MIME allowlist, size cap, out-of-web-root storage.

## 7. Realtime

Socket.IO gateway namespaced per concern (`/chat`, `/agents`, `/files`). Rooms
are keyed by `userId`; with auth disabled the handshake resolves to the local
user (`apps/api/src/core/ws/ws-auth.ts`).

## 8. Build & run

Turborepo orchestrates TS packages; the AI service builds via its own Dockerfile.
`pnpm dev` runs web + api + ai together. See the root `README.md`.
