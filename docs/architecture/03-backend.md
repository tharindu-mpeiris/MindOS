# 03 — Backend Architecture

## Current state

`apps/api` has two modules that follow Clean Architecture properly (`chat`,
`mcp`) and two that do not (`agent`, `graph` — services talk to Prisma or Gemini
directly). The pattern is established and correct; it just needs to be applied
consistently and extended with the modules the live agent requires.

## Target structure

```
apps/api/src/
├── main.ts
├── app.module.ts
│
├── core/                                # cross-cutting infrastructure
│   ├── config/          env.validation.ts (zod), config.module.ts
│   ├── prisma/          prisma.service.ts, prisma.module.ts
│   ├── redis/           redis.service.ts, redis.module.ts
│   ├── queue/           bullmq.module.ts, queue.constants.ts     ← new
│   ├── events/          event-bus.module.ts, domain-event.ts     ← new
│   ├── telemetry/       otel.module.ts, tracing.ts, metrics.ts   ← new
│   ├── filters/         all-exceptions.filter.ts
│   ├── interceptors/    logging, timeout, trace-context          ← new
│   ├── pipes/           zod-validation.pipe.ts
│   └── ws/              ws-auth.ts, socket-redis.adapter.ts      ← new
│
├── modules/
│   ├── chat/            ✅ exists — reference implementation
│   ├── mcp/             ✅ exists — tool hub
│   ├── graph/           ⚠️ exists, needs layering
│   ├── agent/           ⚠️ exists, replaced by agent runtime (doc 04)
│   ├── voice/           ← new — session lifecycle, LiveKit tokens
│   ├── memory/          ← new — working / short-term / long-term tiers
│   ├── rag/             ← new — retrieval orchestration (wraps apps/ai)
│   ├── tools/           ← new — unified tool registry + execution
│   ├── knowledge/       ← new — notes + files + documents
│   ├── conversation/    ← new — session aggregate across text + voice
│   └── analytics/       ← new — turn metrics, quality signals
│
└── health.controller.ts
```

Deliberately **not** included, per the single-user constraint: `auth`, `users`,
`organization`, `billing`. `userId` scoping remains in every repository as the
forward-compatible seam.

## Module anatomy

Every module follows the shape already set by `modules/chat`:

```
modules/voice/
├── domain/
│   ├── voice-session.entity.ts        # invariants, state transitions — no Nest, no Prisma
│   ├── voice-session.state.ts         # the state machine
│   └── voice.errors.ts                # typed domain errors
├── application/
│   ├── ports/
│   │   ├── voice-session.repository.port.ts
│   │   └── realtime-transport.port.ts # LiveKit abstracted away
│   ├── use-cases/
│   │   ├── start-voice-session.use-case.ts
│   │   ├── handle-turn.use-case.ts
│   │   ├── interrupt-turn.use-case.ts
│   │   └── end-voice-session.use-case.ts
│   └── dto/                           # inferred from @mindos/shared zod schemas
├── infrastructure/
│   ├── prisma-voice-session.repository.ts
│   └── livekit-transport.adapter.ts
├── presentation/
│   ├── voice.controller.ts            # REST
│   ├── internal-voice.controller.ts   # called by apps/voice worker
│   └── voice.gateway.ts               # Socket.IO
└── voice.module.ts
```

**Dependency rule.** `domain` imports nothing. `application` imports `domain` and
its own ports. `infrastructure` implements ports. `presentation` calls use cases.
Nothing flows inward. Enforced by an ESLint boundary rule
([11-standards.md](11-standards.md)).

### Controllers stay thin

Parse, delegate, map. No branching on business conditions.

```ts
@Controller('voice/sessions')
export class VoiceController {
  constructor(
    private readonly start: StartVoiceSessionUseCase,
    private readonly end: EndVoiceSessionUseCase,
  ) {}

  @Post()
  @UsePipes(new ZodValidationPipe(startVoiceSessionSchema))
  async create(
    @CurrentUser() userId: string,
    @Body() dto: StartVoiceSessionDto,
  ): Promise<VoiceSessionResponse> {
    return this.start.execute({ userId, ...dto });
  }

  @Delete(':id')
  @HttpCode(204)
  async destroy(@CurrentUser() userId: string, @Param('id') id: string): Promise<void> {
    await this.end.execute({ userId, sessionId: id });
  }
}
```

### Use cases hold orchestration

One public method. Explicit input and output types. Transaction boundaries and
event emission live here.

```ts
@Injectable()
export class StartVoiceSessionUseCase {
  constructor(
    @Inject(VOICE_SESSION_REPOSITORY) private readonly repo: VoiceSessionRepositoryPort,
    @Inject(REALTIME_TRANSPORT) private readonly transport: RealtimeTransportPort,
    private readonly events: EventBus,
  ) {}

  async execute(input: StartVoiceSessionInput): Promise<VoiceSessionResponse> {
    const active = await this.repo.findActiveByUser(input.userId);
    if (active) throw new ConcurrentVoiceSessionError(active.id);

    const session = VoiceSession.create({
      userId: input.userId,
      agentId: input.agentId,
      locale: input.locale ?? 'en-US',
    });

    await this.repo.save(session);

    // Room provisioning is external and can fail — compensate rather than orphan.
    let room: RoomGrant;
    try {
      room = await this.transport.createRoom(session.id, session.userId);
    } catch (err) {
      await this.repo.markFailed(session.id, 'ROOM_PROVISION_FAILED');
      throw new VoiceTransportError(err);
    }

    await this.events.publish(new VoiceSessionStartedEvent(session.id, session.userId));

    return { sessionId: session.id, roomName: room.name, token: room.token, url: room.url };
  }
}
```

### Domain services

For logic spanning entities that belongs to neither. Memory ranking is the
clearest example — it is pure, testable, and must not know about Prisma:

```ts
// modules/memory/domain/memory-ranking.service.ts
export class MemoryRankingService {
  /**
   * Blend semantic similarity with recency decay and stored importance.
   * Pure function of its inputs — no I/O, exhaustively unit-testable.
   */
  rank(candidates: ScoredMemory[], now: Date): ScoredMemory[] {
    return candidates
      .map((m) => {
        const ageDays = (now.getTime() - m.lastUsedAt.getTime()) / 86_400_000;
        const recency = Math.exp(-ageDays / MEMORY_HALF_LIFE_DAYS);
        return { ...m, score: 0.55 * m.similarity + 0.25 * recency + 0.20 * m.importance };
      })
      .sort((a, b) => b.score - a.score);
  }
}
```

### Repository ports

Interfaces in `application/ports`, Prisma implementations in `infrastructure`,
wired by token. This is what makes use cases unit-testable without a database.

```ts
export const VOICE_SESSION_REPOSITORY = Symbol('VoiceSessionRepository');

export interface VoiceSessionRepositoryPort {
  save(session: VoiceSession): Promise<void>;
  findById(id: string, userId: string): Promise<VoiceSession | null>;
  findActiveByUser(userId: string): Promise<VoiceSession | null>;
  appendTurn(sessionId: string, turn: AgentTurn): Promise<void>;
  markFailed(id: string, reason: string): Promise<void>;
}
```

**Every method takes `userId`.** Not because auth is enabled, but because the
row-scoping discipline is what makes tenancy a schema change later instead of an
audit of every query.

## Events

An in-process event bus backed by Redis Streams for cross-service fan-out. This
is not full CQRS — that would be ceremony without payoff at this scale. It is
event-driven where events genuinely decouple things.

```ts
export abstract class DomainEvent {
  readonly occurredAt = new Date();
  readonly eventId = randomUUID();
  abstract readonly name: string;
  abstract readonly userId: string;
}

export class TurnCompletedEvent extends DomainEvent {
  readonly name = 'turn.completed';
  constructor(
    readonly userId: string,
    readonly sessionId: string,
    readonly turnId: string,
    readonly transcript: string,
    readonly response: string,
  ) { super(); }
}
```

Handlers are thin and **must not block the turn** — they enqueue:

```ts
@Injectable()
export class TurnCompletedHandler {
  constructor(@InjectQueue(QUEUES.MEMORY) private readonly memory: Queue) {}

  @OnEvent('turn.completed')
  async handle(e: TurnCompletedEvent): Promise<void> {
    await this.memory.add('extract-memories', {
      userId: e.userId, turnId: e.turnId, transcript: e.transcript, response: e.response,
    }, { jobId: `mem:${e.turnId}`, attempts: 3, backoff: { type: 'exponential', delay: 2000 } });
  }
}
```

`jobId` derived from `turnId` gives idempotency for free — a redelivered event
cannot double-process.

### Where CQRS is worth it

Only where read and write models genuinely diverge:

| Area | Split? | Reason |
|---|---|---|
| Conversation history | **Yes** | Writes are single-turn appends; reads are paginated projections with citations, tool traces, and audio URLs. A read model avoids N+1 across four tables. |
| Analytics | **Yes** | Aggregations over turns/tools; served from a rollup table written by a worker. |
| Everything else | No | CRUD. A command bus over `notes` is pure overhead. |

## Queues and workers

BullMQ on the existing Redis. Workers run as a separate deployment
(`apps/worker`) so a slow ingestion job cannot starve the API event loop.

| Queue | Jobs | Concurrency | Notes |
|---|---|---|---|
| `document` | `parse`, `chunk-embed`, `reindex` | 4 | CPU/IO heavy; scales on queue depth |
| `memory` | `extract`, `consolidate`, `decay` | 8 | Short jobs; `consolidate` runs nightly |
| `conversation` | `summarize`, `title`, `transcript-compact` | 4 | LLM-bound |
| `graph` | `extract-entities`, `link` | 2 | Batched from completed turns |
| `analytics` | `rollup-turn-metrics` | 4 | Fan-in to rollup tables |
| `maintenance` | `prune-sessions`, `expire-recordings` | 1 | Cron via BullMQ repeatable jobs |

Defaults:

```ts
{
  attempts: 3,
  backoff: { type: 'exponential', delay: 2_000 },
  removeOnComplete: { age: 3600, count: 1_000 },
  removeOnFail: { age: 24 * 3600 },
}
```

**Dead-letter handling.** A job exhausting its attempts writes to a
`failed_jobs` table with the payload and error, and increments a Prometheus
counter that alerts. Silently discarded failures are how memory extraction stops
working for a month before anyone notices.

## Socket.IO at scale

Sticky sessions plus the Redis adapter, so multiple API replicas can address a
client connected to any of them:

```ts
// core/ws/socket-redis.adapter.ts
export class RedisIoAdapter extends IoAdapter {
  private adapterConstructor: ReturnType<typeof createAdapter>;

  async connectToRedis(url: string): Promise<void> {
    const pub = new Redis(url);
    const sub = pub.duplicate();
    this.adapterConstructor = createAdapter(pub, sub);
  }

  createIOServer(port: number, options?: ServerOptions): unknown {
    const server = super.createIOServer(port, options);
    server.adapter(this.adapterConstructor);
    return server;
  }
}
```

Rooms are keyed `user:{userId}` and `session:{voiceSessionId}`. The voice worker
emits to `session:*` via the API's internal endpoint rather than connecting to
Redis itself, keeping the fan-out contract in one place.

## Transactions

Prisma interactive transactions at the use-case boundary, never inside
repositories — a repository that opens its own transaction cannot compose.

```ts
await this.prisma.$transaction(async (tx) => {
  const turn = await tx.agentTurn.create({ data: { ...turnData } });
  await tx.toolExecution.createMany({ data: executions.map((e) => ({ ...e, turnId: turn.id })) });
  await tx.voiceSession.update({
    where: { id: sessionId },
    data: { turnCount: { increment: 1 }, lastTurnAt: new Date() },
  });
}, { timeout: 10_000, isolationLevel: 'ReadCommitted' });
```

Keep external calls (LLM, HTTP, S3) **outside** transactions. Holding a Postgres
connection open across a 3-second model call exhausts the pool under load — this
is the most common way a Node service falls over.

## Configuration

Extend the existing zod env validation:

```ts
export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']),
  API_PORT: z.coerce.number().default(4000),
  DATABASE_URL: z.string().url(),
  REDIS_URL: z.string().url(),

  GEMINI_API_KEY: z.string().min(1),
  GEMINI_CHAT_MODEL: z.string().default('gemini-2.5-flash'),

  LIVEKIT_URL: z.string().url(),
  LIVEKIT_API_KEY: z.string().min(1),
  LIVEKIT_API_SECRET: z.string().min(1),

  AI_SERVICE_URL: z.string().url(),
  INTERNAL_SERVICE_TOKEN: z.string().min(32),

  S3_BUCKET: z.string(),
  AWS_REGION: z.string().default('us-east-1'),

  OTEL_EXPORTER_OTLP_ENDPOINT: z.string().url().optional(),

  TURN_TIMEOUT_MS: z.coerce.number().default(30_000),
  TOOL_TIMEOUT_MS: z.coerce.number().default(10_000),
  MAX_TOOL_ITERATIONS: z.coerce.number().default(8),
});
```

Fail fast at boot on invalid config. A service that starts with a missing
`LIVEKIT_API_SECRET` and fails on the first call is strictly worse than one that
refuses to start.
