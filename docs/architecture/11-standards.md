# 11 — Engineering Standards

Conventions the codebase mostly follows already, written down so they survive
contact with new modules and new contributors.

## Naming

### Files

| Kind | Convention | Example |
|---|---|---|
| React components | `kebab-case.tsx` | `message-bubble.tsx` |
| Hooks | `use-<thing>.ts` | `use-voice-agent.ts` |
| NestJS providers | `<name>.<role>.ts` | `chat.service.ts`, `prisma-chat.repository.ts` |
| Use cases | `<verb>-<noun>.use-case.ts` | `start-voice-session.use-case.ts` |
| Ports | `<name>.port.ts` | `chat.repository.port.ts` |
| Domain errors | `<module>.errors.ts` | `chat.errors.ts` |
| Contracts | `<domain>.ts` in `packages/shared/src/contracts/` | `voice-agent.ts` |
| Tests | `<subject>.spec.ts` (unit), `<subject>.e2e-spec.ts` | |
| Python | `snake_case.py` | `gemini_client.py` |

This matches the existing tree. Keep it.

### Code

| Kind | Convention |
|---|---|
| Types, interfaces, classes | `PascalCase`, no `I` prefix |
| Variables, functions | `camelCase` |
| Constants | `SCREAMING_SNAKE_CASE` |
| DI tokens | `SCREAMING_SNAKE_CASE` symbols — `export const CHAT_REPOSITORY = Symbol('ChatRepository')` |
| Enums (Prisma) | `SCREAMING_SNAKE_CASE` members |
| Tool names | `snake_case` verb-first — `search_knowledge`, `create_event` |
| WS events | `domain.action` — `tool.started`, `response.stream` |
| Queue jobs | `domain.action` — `document.ingest` |
| Metrics | `mindos_<subsystem>_<name>_<unit>` — `mindos_voice_first_audio_ms` |

Tool names are read by the model. `search_knowledge` selects more reliably than
`kbSearch`. Treat the name and description as prompt text, because they are.

## Coding standards

### TypeScript

```jsonc
{
  "strict": true,
  "noUncheckedIndexedAccess": true,     // array access yields T | undefined
  "exactOptionalPropertyTypes": true,
  "noImplicitOverride": true,
  "noFallthroughCasesInSwitch": true,
  "verbatimModuleSyntax": true          // type-only imports stay erased
}
```

`noUncheckedIndexedAccess` is the highest-value flag here. The existing code has
patterns like `res.choices[0]?.message` — correct because it was written
carefully, but the compiler was not enforcing it.

Rules:

- **No `any`.** `unknown` plus a zod parse at the boundary. Escape hatches
  require an inline justification comment.
- **Explicit return types on exported functions.** Inference is fine internally;
  a public signature should not change silently.
- **`readonly` on props and DTOs.** Accidental mutation of a DTO is a real bug
  class in a layered architecture.
- **Discriminated unions over optional-field soup:**

  ```ts
  type ToolResult =
    | { ok: true;  data: unknown }
    | { ok: false; error: ErrorClass; detail: string; retryable: boolean };
  ```

- **Errors are typed.** Domain errors extend a module base class
  (`chat.errors.ts` sets the pattern); the exception filter maps them to HTTP.
  Never throw a bare `Error` from a use case.

### Import boundaries

Enforced, not documented-and-ignored:

```jsonc
// .eslintrc — apps/api
"no-restricted-imports": ["error", {
  "patterns": [
    { "group": ["**/infrastructure/**"], "message": "Domain and application must not import infrastructure." },
    { "group": ["@prisma/client", "@mindos/database"], "message": "Only infrastructure may import Prisma." }
  ]
}]
```

```jsonc
// .eslintrc — apps/web
"no-restricted-imports": ["error", {
  "patterns": [
    { "group": ["@/features/*/!(index)", "@/features/*/*"], "message": "Import features through their barrel." },
    { "group": ["@/services/*", "@/stores/*"], "message": "components/ must not fetch or subscribe. Use a feature hook." }
  ]
}]
```

The second rule is what keeps the Atomic Design tree from rotting. Without it,
one `useQuery` inside an organism sets the precedent and the boundary is gone
within a month.

### Python

- `ruff` (lint + format), `mypy --strict` on `app/`
- Type hints everywhere; `from __future__ import annotations` at the top (already
  the pattern in `apps/ai`)
- Pydantic models for all boundaries
- No bare `except:` — catch specific types, or `except Exception` with a comment
  explaining why (the existing `# noqa: BLE001` comments do this correctly)

## Testing

### Pyramid

| Level | Share | Speed | What |
|---|---|---|---|
| Unit | 70% | <10ms | Domain entities, use cases with fake ports, pure functions |
| Integration | 25% | <2s | Repositories against real Postgres, gateways, queue handlers |
| E2E | 5% | <30s | Full turn flows, voice session lifecycle |

### Unit — use cases with fake ports

Ports exist so this is possible without a database:

```ts
describe('StartVoiceSessionUseCase', () => {
  let repo: FakeVoiceSessionRepository;
  let transport: FakeRealtimeTransport;
  let useCase: StartVoiceSessionUseCase;

  beforeEach(() => {
    repo = new FakeVoiceSessionRepository();
    transport = new FakeRealtimeTransport();
    useCase = new StartVoiceSessionUseCase(repo, transport, new FakeEventBus());
  });

  it('rejects a second concurrent session', async () => {
    await repo.save(aVoiceSession({ userId: 'u1', status: 'ACTIVE' }));
    await expect(useCase.execute({ userId: 'u1', agentId: 'a1' }))
      .rejects.toThrow(ConcurrentVoiceSessionError);
  });

  it('marks the session failed when room provisioning fails', async () => {
    transport.failNext(new Error('livekit unreachable'));
    await expect(useCase.execute({ userId: 'u1', agentId: 'a1' }))
      .rejects.toThrow(VoiceTransportError);
    expect(repo.last()?.status).toBe('FAILED');   // no orphaned session
  });
});
```

The second test is the kind that pays for itself — compensation on partial
failure is exactly what is skipped under deadline and exactly what causes
mystery rows in production.

### Integration — real Postgres

Testcontainers, not mocks. A mocked Prisma client tests the mock, not the query,
and the pgvector queries in this system are where the real risk lives.

```ts
const container = await new PostgreSqlContainer('pgvector/pgvector:pg16').start();
```

Each test runs in a transaction that is rolled back, so tests are isolated
without truncation between them.

### Agent-specific testing

Conventional testing does not cover the parts most likely to break.

**Deterministic tool-loop tests.** Stub the model client with a scripted
sequence of responses. This tests the runtime, not the model:

```ts
llm.script([
  { toolCalls: [{ name: 'search_knowledge', args: { query: 'pricing' } }] },
  { content: 'You settled on usage-based tiers.' },
]);

const turn = await runtime.run({ sessionId: 's1', input: 'what about pricing?' });

expect(turn.status).toBe('COMPLETED');
expect(turn.executions).toHaveLength(1);
expect(turn.executions[0].toolName).toBe('search_knowledge');
```

**Interrupt tests** — the highest-risk path, per
[04](04-agent-runtime.md#interrupt-reconciliation):

```ts
it('truncates the persisted response to audio actually spoken', async () => {
  llm.streamTokens(['You settled ', 'on usage-based ', 'tiers for enterprise.']);
  const turn = runtime.run({ sessionId: 's1', input: 'pricing?' });

  await waitFor(() => runtime.state(turn.id) === 'SPEAKING');
  await runtime.interrupt(turn.id, { spokenMs: 600 });   // ~2 chunks of audio

  const saved = await turns.findById(turn.id);
  expect(saved.status).toBe('INTERRUPTED');
  expect(saved.response).toBe('You settled on usage-based ');
  expect(saved.fullResponse).toContain('enterprise');     // kept for analytics only
});
```

**Evaluation suites** for prompt changes. A fixed set of inputs with assertions
on tool selection and response properties, run on every prompt version bump.
Regressions from prompt edits are invisible to unit tests and obvious to users.

### Coverage

80% on `domain/` and `application/`. No target on `infrastructure/` or
`presentation/` — chasing coverage there produces tests that assert Prisma still
works. Coverage is a smoke detector, not a goal.

## Logging

Structured JSON via pino (already configured through `nestjs-pino`).

| Level | Use |
|---|---|
| `error` | Actionable failure. Includes stack and `traceId`. |
| `warn` | Degraded but handled — provider failover, circuit open, retry exhausted |
| `info` | Lifecycle — session start/end, turn complete, job complete |
| `debug` | Development detail; off in production |

Every log line carries: `traceId`, `spanId`, `userId`, and `sessionId`/`turnId`
where applicable. Propagated via `AsyncLocalStorage` so call sites do not have to
thread it manually.

```ts
logger.info({ turnId, sessionId, durationMs, toolCount, status }, 'turn completed');
```

Rules:

- **Never log content.** No transcripts, message bodies, tool arguments, or
  retrieved chunks. Log ids, lengths, and counts. Redaction is configured in
  [08-security.md](08-security.md#pii-protection), but the first line of defence
  is not writing it.
- **One log per event, not per step.** A turn produces one `info` line with a
  timing breakdown, not eight.
- **No `console.log`.** `main.ts:42` currently uses it for the boot banner —
  acceptable there, nowhere else.

## Error handling

```
Domain error  →  thrown by use case
             →  AllExceptionsFilter maps to HTTP + code
             →  client receives the standard envelope
```

```ts
export abstract class DomainError extends Error {
  abstract readonly code: string;
  abstract readonly status: number;
  constructor(message: string, readonly details?: Record<string, unknown>) { super(message); }
}

export class ConcurrentVoiceSessionError extends DomainError {
  readonly code = 'SESSION_ALREADY_ACTIVE';
  readonly status = 409;
  constructor(readonly existingSessionId: string) {
    super('A voice session is already active', { existingSessionId });
  }
}
```

Principles:

- **Fail fast at boundaries, degrade gracefully in the middle.** Reject an invalid
  request immediately; do not fail a turn because one MCP server is unreachable.
- **Never swallow.** An empty `catch {}` requires a comment explaining why the
  error is genuinely ignorable. The existing code does this correctly in a few
  places (`/* mic denied — orb still works */`) — keep that standard.
- **Tool errors return, they do not throw.** Per
  [04](04-agent-runtime.md#execution), structured failures let the model recover.
- **`AbortSignal` everywhere in the turn path.** Any await that cannot be
  cancelled is a barge-in bug waiting to happen.

## Caching

| What | Where | TTL | Invalidation |
|---|---|---|---|
| Tool registry (resolved) | Redis | 60s | On MCP server change |
| Agent profiles | Redis | 5m | On agent update |
| Prompt templates | In-process | process lifetime | Deploy |
| Embeddings for repeated queries | Redis, hash key | 1h | TTL |
| RAG results | Redis, `hash(query+filters)` | 5m | TTL |
| Session state | Redis | 1h sliding | On session end |
| Model prompt cache | Provider-side | provider | Automatic |

Two of these matter disproportionately:

**Provider prompt caching.** The system prompt plus tool schemas are stable
across a session and are the bulk of input tokens. Caching them cuts both cost
and TTFT — and TTFT is on the voice critical path.

**Tool registry caching.** Resolving MCP tools means probing every enabled
server. Doing that per turn adds real latency and hammers the servers. 60s is
short enough that a newly enabled server appears promptly.

Cache-aside, always. Never let a cache write failure fail the request.

## Performance

### Budgets

| Path | Target |
|---|---|
| REST read (p95) | < 100ms |
| REST write (p95) | < 250ms |
| RAG retrieval (p95) | < 150ms |
| Context build (p95) | < 120ms |
| Voice first audio (p95) | < 1.2s |
| WS event delivery (p95) | < 50ms |

Budgets in CI, not just documentation. A performance test that runs nightly
against staging and fails on regression catches the slow drift that nobody
notices until it is a rewrite.

### Rules

- **Parallelize independent I/O.** `Promise.all`, always. The context builder is
  the canonical case.
- **No external calls inside transactions.** Repeated from
  [03](03-backend.md#transactions) because it is the most common way this class
  of service falls over.
- **Stream, never buffer.** Model responses, file uploads, large exports.
- **Paginate everything.** Cursor-based; offset degrades on large tables.
- **Watch for N+1.** Prisma `include` over loops; log queries in development.
- **Index before you need it.** Every `where` on a growing table.
- **Batch high-frequency UI updates.** rAF-batch token streams client-side.

### Node specifics

- `--max-old-space-size` set below the container memory limit, or the OOM killer
  wins before V8 has a chance to GC.
- Never block the event loop. Move CPU work to `apps/worker` or `apps/ai`.
- Prisma connection pool sized against PgBouncer, not `max_connections`.

## Monitoring metrics

RED for services, USE for resources, plus domain metrics that actually predict
user pain.

### Service (RED)

```
mindos_http_requests_total{method,route,status}
mindos_http_request_duration_ms{method,route}      histogram
mindos_ws_connections_active
mindos_ws_events_total{event,direction}
```

### Domain — the ones worth alerting on

```
mindos_turn_duration_ms{modality,status}           histogram
mindos_turn_ttft_ms{modality}                      histogram
mindos_voice_first_audio_ms                        histogram
mindos_voice_active_sessions                       gauge
mindos_voice_interruptions_total                   counter
mindos_tool_executions_total{tool,ok}              counter
mindos_tool_duration_ms{tool}                      histogram
mindos_tool_circuit_state{tool}                    gauge
mindos_rag_retrieval_duration_ms                   histogram
mindos_context_prefetch_hits_total{hit}            counter
mindos_memory_retrieved_count                      histogram
mindos_model_tokens_total{model,type}              counter
mindos_model_cost_usd_total{model}                 counter
mindos_queue_depth{queue}                          gauge
mindos_queue_job_duration_ms{queue,job}            histogram
```

The three that predict user-visible problems earliest:

1. **`mindos_voice_first_audio_ms` p95** — the number users feel.
2. **`mindos_voice_interruptions_total` rate** — a rise means responses got too
   long or endpointing regressed. Both are quality regressions that never show
   up as errors.
3. **`mindos_context_prefetch_hits_total`** — a falling hit rate means the
   speculative prefetch heuristic has drifted, and latency is quietly rising.

### SLOs

| SLO | Target | Window |
|---|---|---|
| API availability | 99.5% | 30d |
| Turn success rate | 99% | 7d |
| Voice first audio p95 | < 1.2s | 7d |
| RAG retrieval p95 | < 150ms | 7d |

Alert on burn rate, not on instantaneous breach. A single slow minute is noise;
consuming a week of budget in an hour is an incident.
