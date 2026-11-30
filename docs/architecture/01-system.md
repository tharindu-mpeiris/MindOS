# 01 — System Architecture

## Service topology

Four services plus the data plane. `apps/voice` is new; the rest are evolutions
of what exists.

```mermaid
graph TB
    subgraph client["Browser"]
        WEB["Next.js 15 / React 19<br/>RSC shell + client islands"]
        RTC["LiveKit Client SDK<br/>WebRTC audio"]
    end

    subgraph edge["Edge"]
        ALB["ALB / Ingress<br/>TLS, WS upgrade"]
        SFU["LiveKit SFU<br/>media plane"]
    end

    subgraph core["Control plane"]
        API["apps/api — NestJS<br/>domain, tools, persistence<br/>Socket.IO gateways"]
        WORK["apps/worker — BullMQ<br/>ingest, memory, summaries"]
    end

    subgraph compute["Stateless compute"]
        VOICE["apps/voice — LiveKit Agent<br/>VAD, STT, turn detect, TTS"]
        AI["apps/ai — FastAPI<br/>embeddings, retrieval"]
    end

    subgraph data["Data plane"]
        PG[("PostgreSQL 16<br/>+ pgvector")]
        REDIS[("Redis<br/>cache, queues, session")]
        S3[("S3<br/>files, recordings")]
    end

    LLM["Gemini 2.5 Flash"]

    WEB -->|"REST + Socket.IO"| ALB
    RTC <-->|"WebRTC / SRTP"| SFU
    ALB --> API
    SFU <-->|"audio tracks"| VOICE
    VOICE -->|"internal HTTP<br/>turn, tools, context"| API
    API --> AI
    API --> LLM
    VOICE -.->|"STT / TTS vendors"| LLM
    API --> PG
    API --> REDIS
    WORK --> PG
    WORK --> REDIS
    AI --> PG
    API --> S3
    WORK --> S3
```

## Component responsibilities

### `apps/web` — Next.js 15

Thin client. Owns presentation and the LiveKit room connection only.

- Renders the workspace shell as Server Components; interactive surfaces
  (chat dock, voice orb, graph canvas, MCP manager) are client islands.
- Holds a LiveKit room token fetched from the API; publishes the mic track and
  subscribes to the agent's audio track.
- Receives agent state, transcripts, and tool progress over Socket.IO — **not**
  over the LiveKit data channel, so the UI event stream survives media
  reconnects and remains debuggable with existing tooling.
- Never talks to `apps/ai` or `apps/voice` directly.

### `apps/api` — NestJS

The domain authority and the only writer to Postgres.

- Owns all entities, use cases, and repositories.
- Owns the **tool registry**: builtin tools, MCP-backed tools, and business API
  tools resolve through one descriptor format. The voice worker never executes a
  tool itself; it asks the API to.
- Runs the **agent runtime** — the reasoning loop, tool selection, memory
  read/write, and turn persistence.
- Hosts Socket.IO gateways (`/chat`, `/agent`, `/graph`) and mints LiveKit
  access tokens.
- Enqueues background jobs to BullMQ.

### `apps/voice` — LiveKit Agent worker *(new)*

A long-lived worker process that joins LiveKit rooms as a participant. Python,
using `livekit-agents`.

- Owns the **media path only**: VAD, streaming STT, turn detection, TTS
  synthesis, and playback into the room.
- Calls `apps/api` over internal HTTP for everything semantic: build context,
  run the turn, execute tools.
- Stateless per room; state lives in Redis keyed by `voiceSessionId`.

**Why a separate service.** LiveKit agents are long-lived, sticky, CPU/RTT-bound
worker processes with a completely different scaling curve from request/response
HTTP. Embedding them in FastAPI would couple embedding throughput to concurrent
call count. Separating them also lets the media plane scale on connection count
while the control plane scales on request rate.

**Why Python.** The mature VAD (Silero) and semantic turn-detector models ship
in the Python `livekit-agents` ecosystem. A Node SDK exists and would match the
rest of the stack, but the turn-detection quality gap is the dominant factor in
perceived conversational latency. Trade-off accepted: one more language in the
repo, already justified by `apps/ai`.

### `apps/ai` — FastAPI

Unchanged in role, extended in scope.

- Embeddings, chunking, hybrid retrieval (vector + trigram), reranking.
- File parsing: PDF text extraction, OCR, batch audio transcription.
- Stateless, horizontally scalable, reachable only from `apps/api` and
  `apps/worker` behind the internal service token.

### `apps/worker` — BullMQ workers *(new)*

Off-turn work that must never block a conversation.

- Document ingestion and re-embedding.
- Memory consolidation and importance decay.
- Session summarization and transcript compaction.
- Knowledge-graph extraction from completed conversations.

## Request flow — text chat turn

```mermaid
sequenceDiagram
    participant U as Browser
    participant API as apps/api
    participant R as Redis
    participant AI as apps/ai
    participant L as Gemini 2.5 Flash
    participant Q as BullMQ

    U->>API: WS message.send { chatId, content }
    API->>API: persist Message(role=USER)
    API-->>U: message.created
    API-->>U: agent.state { thinking }

    par Context assembly (parallel fan-out)
        API->>R: working memory (turn buffer)
        API->>AI: POST /search (RAG)
        API->>API: long-term memory query
    end
    API->>API: compose prompt (budgeted)

    loop max 8 iterations
        API->>L: chat.completions (stream, tools)
        alt tool call
            API-->>U: tool.started
            API->>API: registry.execute
            API-->>U: tool.completed
        else content
            L-->>API: token
            API-->>U: response.stream { delta }
        end
    end

    API->>API: persist Message(role=ASSISTANT) + AgentTurn
    API-->>U: response.completed
    API->>Q: enqueue memory.extract, graph.extract
```

## Voice streaming flow

```mermaid
sequenceDiagram
    participant Mic as Mic
    participant SFU as LiveKit SFU
    participant V as apps/voice
    participant API as apps/api
    participant L as Gemini 2.5 Flash
    participant TTS as TTS vendor

    Mic->>SFU: Opus frames (WebRTC)
    SFU->>V: subscribed audio track

    V->>V: VAD — speech start
    V-->>API: turn.speech_started
    API-->>Mic: agent.state { listening }

    loop while speaking
        V->>V: streaming STT → interim transcript
        V-->>API: turn.partial { text }
        API-->>Mic: transcript.partial
        Note over API: speculative context prefetch<br/>on stable partials
    end

    V->>V: turn detector — end of utterance
    V->>API: POST /internal/turns { final transcript }

    API->>API: context build (prefetched — near-zero cost)
    API->>L: stream completion + tools

    loop sentence-chunked
        L-->>API: token
        API-->>V: SSE text delta
        V->>TTS: synthesize sentence
        TTS-->>V: audio chunk
        V->>SFU: publish audio
        SFU->>Mic: agent speech
    end

    alt barge-in — VAD fires while agent speaking
        V->>V: stop playback, flush egress buffer
        V->>API: POST /internal/turns/:id/interrupt { spokenMs }
        API->>API: abort LLM stream
        API->>API: truncate assistant message to spoken audio
        API-->>Mic: agent.state { listening }
    end

    API->>API: persist AgentTurn + ToolExecution rows
```

The critical detail is the **interrupt path**. When the user barges in, the
assistant's message must be truncated to what was *actually rendered as audio*,
not what the LLM generated. Persisting the full generation would leave the model
believing it said things the user never heard, which corrupts every subsequent
turn. See [05-voice.md](05-voice.md#barge-in).

## Data flow — document ingestion

```mermaid
graph LR
    UP["Upload"] --> API["apps/api<br/>FileAsset PENDING"]
    API --> S3[("S3")]
    API --> Q["BullMQ<br/>document.ingest"]
    Q --> W["apps/worker"]
    W --> AI["apps/ai<br/>parse + chunk + embed"]
    AI --> PG[("embeddings<br/>HNSW cosine")]
    W --> API2["status READY"]
    API2 --> WS["Socket.IO<br/>document.ready"]
```

Ingestion is fully asynchronous. The upload request returns as soon as the
object lands in S3 and the `FileAsset` row is written; everything else is a job.
This keeps a 200-page PDF from occupying an HTTP worker for 90 seconds.

## Service communication

| Edge | Protocol | Auth | Notes |
|---|---|---|---|
| Browser → API | HTTPS + Socket.IO | none (single-user) | Network-isolated; see [08](08-security.md) |
| Browser ↔ SFU | WebRTC / SRTP | LiveKit JWT from API | Short-lived, room-scoped |
| voice → API | HTTP/1.1 + SSE | `INTERNAL_SERVICE_TOKEN` | SSE for token streaming back to TTS |
| API → ai | HTTP/1.1 | `INTERNAL_SERVICE_TOKEN` | Existing pattern, unchanged |
| worker → ai | HTTP/1.1 | `INTERNAL_SERVICE_TOKEN` | |
| API ↔ Redis | RESP | ACL | Cache, BullMQ, session state, Socket.IO adapter |

The internal token pattern already exists (`apps/ai/app/security.py`) and is
reused for the voice service rather than introducing a second mechanism.

## Failure modes and degradation

Every voice-path dependency has a defined fallback. The conversation must never
hang silently.

| Failure | Detection | Degradation |
|---|---|---|
| STT vendor down | stream error / no partials in 3s | Fail over to secondary STT provider; if both down, agent speaks an apology and the session ends cleanly |
| TTS vendor down | synth error | Fail over to secondary; last resort emit text-only to the UI and speak nothing |
| LLM timeout | no first token in 5s | Cancel, speak a filler, retry once with reduced context; then hand off |
| Tool timeout | per-tool deadline | Return structured error to model, let it recover conversationally |
| MCP server unreachable | connection probe | Drop those tools from the registry for the turn, log, continue |
| RAG unavailable | HTTP error | Proceed without retrieved context, flag lowered confidence on the turn |
| Redis down | connection error | Working memory lost; degrade to stateless turns, keep serving |
| Postgres down | connection error | Reject new sessions; existing sessions finish and buffer turns to Redis for replay |

The pattern throughout: **lose capability, not the conversation.**
