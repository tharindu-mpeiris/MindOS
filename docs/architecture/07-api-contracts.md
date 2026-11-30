# 07 — API Contracts

All request and response shapes are zod schemas in `packages/shared/src/contracts/`,
consumed by both `apps/api` (validation) and `apps/web` (typing). This already
works; it is extended, not changed.

## Conventions

| Rule | Detail |
|---|---|
| Base path | `/api` (set in `main.ts`) |
| Casing | `camelCase` JSON, `kebab-case` paths |
| IDs | UUID v4 strings |
| Timestamps | ISO 8601 UTC (`2026-07-21T09:48:00.000Z`) |
| Pagination | Cursor-based: `?cursor=<id>&limit=20`, max 100 |
| Errors | RFC 7807-ish envelope, always the same shape |
| Versioning | None yet. Additive-only changes; `/api/v2` if a break becomes necessary |

### Error envelope

```json
{
  "error": {
    "code": "TOOL_EXECUTION_FAILED",
    "message": "The calendar tool timed out after 10000ms",
    "details": { "toolName": "create_event", "turnId": "..." },
    "traceId": "4bf92f3577b34da6a3ce929d0e0e4736"
  }
}
```

`traceId` is the OpenTelemetry trace id, so a user-reported error maps directly
to a Jaeger trace. This costs nothing to add and saves enormous time in
debugging.

| Status | Code family | Retryable |
|---|---|---|
| 400 | `VALIDATION_FAILED`, `INVALID_ARGS` | no |
| 404 | `NOT_FOUND` | no |
| 409 | `CONFLICT`, `SESSION_ALREADY_ACTIVE` | no |
| 422 | `UNPROCESSABLE` | no |
| 429 | `RATE_LIMITED` (+ `Retry-After`) | yes |
| 500 | `INTERNAL` | yes |
| 503 | `UPSTREAM_UNAVAILABLE` | yes |
| 504 | `UPSTREAM_TIMEOUT` | yes |

## REST

### Conversations

```http
GET /api/chats?cursor=<id>&limit=20
```
```json
{
  "items": [
    { "id": "3f2a…", "title": "Q3 planning", "model": "gemini-2.5-flash",
      "messageCount": 24, "updatedAt": "2026-07-21T09:12:00.000Z" }
  ],
  "nextCursor": "9c1b…"
}
```

```http
POST /api/chats
{ "title": "Q3 planning", "agentId": "assistant-default" }
→ 201 { "id": "3f2a…", "title": "Q3 planning", "sessionId": "8ab1…" }
```

```http
GET /api/chats/{chatId}/messages?cursor=<id>&limit=50
```
```json
{
  "items": [
    {
      "id": "m1", "role": "USER", "content": "What did we decide about pricing?",
      "createdAt": "2026-07-21T09:12:00.000Z"
    },
    {
      "id": "m2", "role": "ASSISTANT",
      "content": "You settled on usage-based tiers…",
      "turnId": "t9", "createdAt": "2026-07-21T09:12:03.100Z",
      "metadata": {
        "citations": [
          { "documentId": "d4", "chunkId": "c17", "title": "Pricing memo", "score": 0.87 }
        ],
        "tools": [{ "name": "search_knowledge", "durationMs": 240, "ok": true }],
        "usage": { "inputTokens": 3200, "outputTokens": 180, "costUsd": 0.0091 }
      }
    }
  ],
  "nextCursor": null
}
```

Messages are sent over WebSocket, not REST — a POST that streams is awkward on
both ends. REST is for history.

### Voice sessions

```http
POST /api/voice/sessions
{ "agentId": "assistant-default", "locale": "en-US", "recordingEnabled": false }
```
```json
{
  "sessionId": "vs_7c2e…",
  "agentSessionId": "as_91ab…",
  "roomName": "mindos-vs_7c2e…",
  "token": "eyJhbGciOiJIUzI1NiJ9…",
  "url": "wss://mindos.livekit.cloud",
  "expiresAt": "2026-07-21T10:03:00.000Z"
}
```

Returns `409 SESSION_ALREADY_ACTIVE` with the existing session id if one is
live — enforced by the partial unique index in [06](06-data-model.md#indexes-requiring-raw-sql),
so two concurrent requests cannot both win.

```http
POST /api/voice/sessions/{id}/token    → refresh before the 15-min expiry
DELETE /api/voice/sessions/{id}        → 204, ends the session and the room
GET  /api/voice/sessions/{id}          → status, turn count, quality metrics
```

### Agents

```http
GET  /api/agents
POST /api/agents
PATCH /api/agents/{id}
```
```json
{
  "name": "Knowledge specialist",
  "kind": "SPECIALIST",
  "promptId": "knowledge-specialist",
  "promptVersion": 2,
  "model": "gemini-2.5-flash",
  "temperature": 0.4,
  "tools": ["search_knowledge", "read_note", "list_documents"],
  "handoffTargets": ["triage-default"],
  "voiceConfig": { "ttsVoice": "calm-female", "sttLocale": "en-US", "strategy": "pipeline" }
}
```

### Turns — observability surface

```http
GET /api/sessions/{sessionId}/turns?limit=50
```
```json
{
  "items": [{
    "id": "t9", "index": 4, "status": "INTERRUPTED",
    "input": "Actually, cancel that and tell me about—",
    "response": "Sure, I'll cancel—",
    "inputSource": "VOICE",
    "timings": { "sttMs": 140, "contextMs": 22, "ttftMs": 410,
                 "firstAudioMs": 640, "totalMs": 1180, "interruptedAtMs": 900 },
    "contextPrefetchHit": true,
    "usage": { "inputTokens": 5800, "outputTokens": 24, "cachedTokens": 4900, "costUsd": 0.0031 },
    "tools": [{ "name": "create_event", "ok": false, "errorClass": "CANCELLED", "durationMs": 310 }]
  }]
}
```

This endpoint is what makes voice debuggable. Without per-turn timings, a
"it felt slow" report is unactionable.

### Documents and RAG

```http
POST /api/documents/upload        → presigned S3 PUT + FileAsset row
{ "filename": "pricing.pdf", "mimeType": "application/pdf", "size": 482913 }
→ 201 { "fileId": "f3…", "uploadUrl": "https://…", "expiresIn": 900 }

POST /api/documents/{fileId}/ingest   → 202 { "jobId": "…" }   (async)

GET  /api/documents?status=READY&cursor=&limit=
GET  /api/documents/{id}
DELETE /api/documents/{id}            → 204, cascades embeddings
```

```http
POST /api/search
{ "query": "pricing tiers", "limit": 8, "mode": "hybrid", "ownerTypes": ["DOCUMENT", "NOTE"] }
```
```json
{
  "query": "pricing tiers",
  "hits": [
    { "chunkId": "c17", "ownerType": "DOCUMENT", "ownerId": "d4",
      "title": "Pricing memo", "content": "…usage-based tiers at…",
      "score": 0.87, "chunkIndex": 3 }
  ],
  "took": 41
}
```

Presigned upload matters: routing a 200MB file through the Node process wastes
memory and blocks the event loop. The client PUTs straight to S3.

### Tools

```http
GET /api/tools
```
```json
{
  "tools": [
    { "name": "search_knowledge", "source": "BUILTIN", "sideEffect": "READ",
      "requiresConfirmation": false, "available": true,
      "description": "Search the user's notes, files, and documents." },
    { "name": "create_event", "source": "MCP", "mcpServerId": "m2",
      "sideEffect": "EXTERNAL", "requiresConfirmation": true, "available": true },
    { "name": "send_email", "source": "HTTP", "sideEffect": "EXTERNAL",
      "requiresConfirmation": true, "available": false,
      "unavailableReason": "CIRCUIT_OPEN" }
  ]
}
```

`available: false` with a reason is deliberate — the UI can show *why* a
capability is missing rather than silently omitting it.

```http
POST /api/tools/{name}/execute    # manual invocation, dev/debug only
{ "arguments": { "query": "pricing" } }
```

### Health

```http
GET /api/health          → 200 { "status": "ok" }               liveness
GET /api/health/ready    → dependency check                     readiness
```
```json
{
  "status": "degraded",
  "checks": {
    "database": { "ok": true,  "latencyMs": 3 },
    "redis":    { "ok": true,  "latencyMs": 1 },
    "ai":       { "ok": true,  "latencyMs": 18 },
    "livekit":  { "ok": false, "error": "connect ETIMEDOUT" }
  }
}
```

Readiness returns 503 when a **required** dependency is down (database, Redis)
and 200 with `degraded` when an optional one is (LiveKit, AI). Failing readiness
on an optional dependency would pull healthy pods from rotation and turn a
partial outage into a total one.

## WebSocket

Socket.IO, namespaced. The existing namespaces (`/chat`, `/agent`, `/graph`)
stay; events are extended.

### Namespaces

| Namespace | Purpose |
|---|---|
| `/chat` | Text conversation streaming |
| `/agent` | Agent state, tool trace, transcripts (both modalities) |
| `/graph` | Live knowledge-graph mutations |

Rooms: `user:{userId}`, `session:{agentSessionId}`.

### Event catalogue

Extending `WS_EVENTS` in `packages/shared/src/constants.ts`. Existing keys are
retained for compatibility during migration; new names use a consistent
`domain.action` form.

```ts
export const WS_EVENTS = {
  // ── existing (kept) ──
  CHAT_TOKEN: 'chat:token',
  CHAT_DONE: 'chat:done',
  CHAT_ERROR: 'chat:error',
  FILE_STATUS: 'file:status',
  GRAPH_SNAPSHOT: 'graph:snapshot',
  GRAPH_NODE_ADDED: 'graph:node_added',
  GRAPH_EDGE_ADDED: 'graph:edge_added',
  AGENT_ASK: 'agent:ask',
  AGENT_STATE: 'agent:state',
  AGENT_STEP: 'agent:step',
  AGENT_TOKEN: 'agent:token',
  AGENT_REPLY: 'agent:reply',
  AGENT_ERROR: 'agent:error',

  // ── connection ──
  CONNECTION_READY: 'connection.ready',

  // ── voice lifecycle ──
  VOICE_START:       'voice.start',
  VOICE_CONNECTED:   'voice.connected',
  VOICE_END:         'voice.end',
  VOICE_ENDED:       'voice.ended',

  // ── transcription ──
  TRANSCRIPT_PARTIAL: 'transcript.partial',
  TRANSCRIPT_FINAL:   'transcript.final',

  // ── turn lifecycle ──
  MESSAGE_CREATED:    'message.created',
  AGENT_THINKING:     'agent.thinking',
  TOOL_STARTED:       'tool.started',
  TOOL_COMPLETED:     'tool.completed',
  TOOL_CONFIRM:       'tool.confirm',        // server → client
  TOOL_CONFIRM_REPLY: 'tool.confirm_reply',  // client → server
  RESPONSE_STREAM:    'response.stream',
  RESPONSE_COMPLETED: 'response.completed',
  RESPONSE_INTERRUPTED: 'response.interrupted',

  // ── session ──
  SESSION_HANDOFF: 'session.handoff',
  SESSION_END:     'session.end',
} as const;
```

### Client → server

```ts
// voice.start
{ agentId?: string; locale?: string; recordingEnabled?: boolean }
// → server replies voice.connected with room credentials

// message.send  (text modality)
{ chatId: string; content: string; agentId?: string }

// tool.confirm_reply
{ turnId: string; executionId: string; approved: boolean }

// voice.end
{ sessionId: string }
```

### Server → client

```ts
// connection.ready
{ userId: string; serverTime: string }

// voice.connected
{ sessionId: string; roomName: string; token: string; url: string; expiresAt: string }

// transcript.partial — high frequency, render at reduced opacity
{ sessionId: string; text: string; confidence: number; isFinal: false }

// transcript.final
{ sessionId: string; turnId: string; text: string; isFinal: true; durationMs: number }

// message.created
{ id: string; chatId: string; role: 'USER' | 'ASSISTANT'; content: string; turnId: string; createdAt: string }

// agent.thinking
{ turnId: string; state: 'CONTEXT_BUILD' | 'REASONING' | 'TOOL_EXEC' | 'RESPONDING' }

// tool.started
{ turnId: string; executionId: string; name: string; label: string; sideEffect: 'READ'|'WRITE'|'EXTERNAL' }
//   label is user-facing: "Searching your notes…"

// tool.completed
{ turnId: string; executionId: string; name: string; ok: boolean; durationMs: number; summary?: string; error?: string }

// tool.confirm — blocks until tool.confirm_reply or timeout (30s → auto-decline)
{ turnId: string; executionId: string; name: string; readback: string; arguments: Record<string, unknown> }

// response.stream — batch on rAF client-side at high token rates
{ turnId: string; messageId: string; delta: string; index: number }

// response.completed
{ turnId: string; messageId: string; content: string;
  citations?: Citation[]; usage: TokenUsage; timings: TurnTimings }

// response.interrupted
{ turnId: string; messageId: string; spokenContent: string; interruptedAtMs: number }

// session.handoff
{ sessionId: string; reason: string; fromAgentId: string; toAgentId?: string; toHuman: boolean; summary: string }

// session.end
{ sessionId: string; reason: string; turnCount: number; durationMs: number }
```

### Voice turn — full event sequence

```
client                          server
  │  voice.start ───────────────►
  │  ◄────────────── voice.connected { token, url }
  │  [LiveKit room join, mic published]
  │
  │  ◄────────────── transcript.partial { "what did we" }
  │  ◄────────────── transcript.partial { "what did we decide about pric" }
  │  ◄────────────── transcript.final   { "what did we decide about pricing" }
  │  ◄────────────── message.created    { role: USER }
  │  ◄────────────── agent.thinking     { state: CONTEXT_BUILD }
  │  ◄────────────── agent.thinking     { state: REASONING }
  │  ◄────────────── tool.started       { search_knowledge, READ }
  │  ◄────────────── tool.completed     { ok: true, 240ms }
  │  ◄────────────── response.stream    { delta: "You settled" }
  │  ◄────────────── response.stream    { delta: " on usage-based" }
  │  [agent audio plays via LiveKit]
  │  ◄────────────── response.completed { citations, usage, timings }
```

With a barge-in at the third delta, `response.stream` stops and
`response.interrupted` arrives instead of `response.completed`. The client keeps
the partial text visible, marked interrupted.

### Confirmation flow

```
  │  ◄────────────── tool.started    { create_event, EXTERNAL }
  │  ◄────────────── tool.confirm    { readback: "Create 'Q3 review' Thursday 2pm?" }
  │                  [voice: agent speaks the readback; UI shows a confirm card]
  │  tool.confirm_reply { approved: true } ──►
  │  ◄────────────── tool.completed  { ok: true }
```

30-second timeout auto-declines and returns control to the model, which can then
say "I'll leave that for now" rather than hanging.

## Internal API — voice worker → apps/api

Not public. Requires `INTERNAL_SERVICE_TOKEN`, the mechanism already used by
`apps/ai`.

```http
POST /internal/turns
Authorization: Bearer <INTERNAL_SERVICE_TOKEN>
{ "sessionId": "vs_7c2e…", "transcript": "what did we decide about pricing",
  "sttConfidence": 0.94, "sttDurationMs": 1840 }
```

Responds with SSE so tokens reach TTS as they are produced:

```
event: turn.started
data: {"turnId":"t9"}

event: tool.started
data: {"name":"search_knowledge","label":"Searching your notes…"}

event: token
data: {"text":"You settled"}

event: token
data: {"text":" on usage-based tiers"}

event: turn.completed
data: {"turnId":"t9","totalMs":1180}
```

```http
POST /internal/turns/{turnId}/interrupt
{ "spokenMs": 900 }
→ 204

POST /internal/turns/prefetch          # speculative context on stable partials
{ "sessionId": "…", "partial": "what did we decide about pric" }
→ 202

POST /internal/voice/sessions/{id}/events   # worker → UI fan-out via Socket.IO
{ "event": "transcript.partial", "payload": { "text": "…", "confidence": 0.71 } }
→ 204
```

The last endpoint is why the worker never touches Redis or Socket.IO directly:
all client fan-out goes through the API, so the WebSocket contract has exactly
one implementation.
