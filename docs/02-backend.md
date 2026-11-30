# 02 — Backend architecture

`MindOs.Service` is a .NET 10 solution of four source projects and three test
projects.

---

## Layers

```
MindOs.Service.Api              ASP.NET Core — endpoints, SignalR hubs, composition
        │ references
        ▼
MindOs.Service.Infrastructure   EF Core, Redis, JWT, outbound HTTP
        │ references
        ▼
MindOs.Service.Application      CQRS handlers, ports, behaviour pipeline
        │ references
        ▼
MindOs.Service.Domain           entities, value objects, enums, domain rules
```

The arrow runs one way and is enforced by the project references themselves, not by
convention. Two consequences are deliberate:

**`Domain` has no package references at all.** Not EF Core, not ASP.NET Core, not a
cache client. It cannot accidentally take a dependency on infrastructure because
there is nothing there to take. One visible effect: the domain models an embedding
as `float[]`, and the pgvector `Vector` type appears only in the infrastructure
mapping. The persistence format never reaches the domain.

**`Infrastructure` has no `FrameworkReference` to ASP.NET Core.** SignalR hubs are
presentation, so they live in `Api`, and the realtime port is implemented there. The
effect is that an infrastructure test needs no web host.

---

## Folder structure

```
MindOs.Service/
├── Directory.Build.props        compiler and analyser policy for every project
├── Directory.Packages.props     every NuGet version, declared once
├── global.json                  opts dotnet test into Microsoft.Testing.Platform
├── .editorconfig                style rules; build-enforced
│
├── src/
│   ├── MindOs.Service.Domain/
│   │   ├── Common/              Entity, AggregateRoot, Result, DomainError, EnumWireFormat
│   │   ├── Constants/           retrieval and pagination defaults
│   │   ├── Enums/               all 31 enums, grouped by area
│   │   └── Features/            one folder per aggregate cluster
│   │       ├── Agents/            Agent, AgentRun, AgentSession, AgentTurn, TurnStateMachine
│   │       ├── Conversations/     Chat, Message
│   │       ├── Graph/             GraphNode, GraphEdge
│   │       ├── Identity/          User, UserSession, UserAccount, UserSettings, Email
│   │       ├── Knowledge/         Note, FileAsset, Document, Embedding
│   │       ├── Mcp/               McpServer
│   │       ├── Memories/          Memory
│   │       ├── Missions/          Mission and its seven child types
│   │       ├── Security/          Credential, AuditLog
│   │       ├── Telemetry/         TurnMetric
│   │       ├── Tools/             ToolExecution
│   │       ├── Voice/             VoiceSession, VoiceErrors
│   │       └── Workspace/         TaskItem, CalendarEvent
│   │
│   ├── MindOs.Service.Application/
│   │   ├── Abstractions/        the ports: Caching, Events, Identity, Messaging,
│   │   │                        Persistence, Realtime, Time
│   │   ├── Behaviors/           logging, validation, caching, ResultFactory
│   │   ├── Messaging/           the Dispatcher implementation
│   │   └── Features/            one folder per slice
│   │       ├── Agents/            Ports (agent and conversation repositories)
│   │       ├── Authentication/    Commands, Queries, Dtos, Ports
│   │       ├── Missions/          Commands, Queries, Dtos, Ports, mapper, snapshot builder
│   │       └── Voice/             Commands, Queries, Dtos, Ports (the transport port)
│   │
│   ├── MindOs.Service.Infrastructure/
│   │   ├── Authentication/      JwtTokenService, SessionActivityTracker, provider catalogue
│   │   ├── Caching/             RedisCacheService
│   │   ├── Configuration/       strongly-typed options, validated at startup
│   │   ├── Events/              DomainEventDispatcher
│   │   ├── Persistence/         DbContext, Configurations, Converters, Interceptors,
│   │   │                        Migrations, Repositories
│   │   ├── Time/                SystemDateTimeProvider
│   │   └── Voice/               LiveKitVoiceTransport — signs join tokens that dispatch the agent
│   │
│   └── MindOs.Service.Api/
│       ├── Authentication/      scheme setup, current-user accessor
│       ├── Configuration/       client app options
│       ├── Endpoints/           one folder per feature
│       ├── Hubs/                MissionHub and its notifier
│       ├── Serialization/       the enum wire-format JSON converter
│       └── Program.cs           composition root
│
└── tests/
    ├── MindOs.Service.Domain.Tests/        pure rules, no substitutes
    ├── MindOs.Service.Application.Tests/   handlers with substituted ports
    └── MindOs.Service.Integration.Tests/   real PostgreSQL and Redis
```

Layers are projects; **slices are folders inside them**. That is the whole of the
"Clean Architecture plus vertical slice" arrangement. A feature's command, its
handler, its DTOs and its ports sit together in `Features/<Name>/`, so adding one
touches one folder per layer rather than four scattered directories.

---

## CQRS without MediatR

MediatR moved to a commercial licence, so the dispatcher here is hand-written. The
surface is deliberately the three methods this codebase uses.

```csharp
public interface IDispatcher
{
    Task<Result> SendAsync(ICommand command, CancellationToken ct = default);
    Task<Result<T>> SendAsync<T>(ICommand<T> command, CancellationToken ct = default);
    Task<Result<T>> QueryAsync<T>(IQuery<T> query, CancellationToken ct = default);
}
```

An endpoint holds a request as its interface; the handler is registered against its
concrete type. Bridging that needs one reflective step, which is taken **once per
request type and cached** as a closed generic adapter. Steady-state cost is a
dictionary lookup and a virtual call, not a reflective invoke.

Commands and queries are distinguished for a reason beyond taste: queries are the
only requests the caching behaviour will serve from cache.

### Why not MediatR, and why not direct injection

Injecting `ICommandHandler<TCommand, TResponse>` straight into each endpoint would
work and would need no reflection. It was rejected because the behaviour pipeline
would then have to be applied by decorating every handler registration, and because
an endpoint would name its handler — making the handler's type part of the
presentation layer's vocabulary.

---

## The behaviour pipeline

Registration order is execution order, outermost first:

1. **Logging** — request name, outcome, duration. Logs the type name and the error
   code, never the request's contents: a command carries note bodies, transcripts
   and token hashes. A handled failure logs at information, not warning — a
   not-found is the system working.
2. **Validation** — runs every registered FluentValidation validator. Failures come
   back as a `Result`, not an exception, so a malformed request does not land in the
   error logs beside genuine faults. A request with no validator passes straight
   through.
3. **Caching** — opt-in. Only a query implementing `ICacheableQuery` is cached, and
   its key is prefixed with the current user.

The pipeline is generic over the response type, which is always a `Result` or
`Result<T>`. Short-circuiting therefore means constructing a type the behaviour
cannot name — handled by `ResultFactory`, which caches one delegate per response
type.

---

## Results, not exceptions

Handlers return `Result` / `Result<T>` carrying a `DomainError`:

```csharp
public sealed record DomainError(string Code, string Message, ErrorType Type);
```

`Code` is stable and machine-readable (`mission.not_found`); clients branch on it.
`Type` classifies the failure, and exactly one place turns that into a status code —
`ResultExtensions.StatusCodeFor`. Adding a failure mode to the domain never means
touching an endpoint.

Exceptions remain for genuinely unexpected faults. "Mission not found" is an
expected outcome of accepting an id from a client, and routing it through the
exception path would put it in the error logs.

Errors are collected per feature — `MissionErrors`, `IdentityErrors`, `McpErrors` —
so a code is defined once. Scattering `DomainError.NotFound(...)` through handlers is
how two call sites return different codes for the same condition.

---

## Persistence

**One generic repository base** supplies the four operations every aggregate shares.
It deliberately does **not** expose `IQueryable`. Leaking a queryable moves query
construction into the application layer and makes it impossible to tell from a
repository what SQL a feature can produce. Feature repositories derive from it and
add intention-named reads.

**The unit of work** commits and then dispatches domain events. Events are drained
before the save and published after it, so a handler that saves again cannot
republish them, and nothing is announced that the transaction rolled back.

**An interceptor stamps `created_at` / `updated_at`** from the injected clock, not
the database's. That matters because session expiry, memory decay and phase progress
all read the same clock, and timestamps from two clocks are not comparable. One
instant is read per save and applied to every row in it.

Details of the model itself are in [04 — Data model](04-data-model.md).

---

## Configuration

Every setting is a strongly-typed options class, bound from `appsettings.json` and
validated with `ValidateOnStart`. A missing signing key or connection string stops
the process at boot rather than surfacing as a 500 on the first request that needs
it.

Nothing is hard-coded. The model names that the legacy schema froze into column
defaults — `gpt-4o-mini` on user settings, `gpt-5.5` on agents and chats, both left
behind by the move to Gemini — are configuration here.

---

## The voice slice

Voice is split across three processes, and this service owns only the session
lifecycle. Audio never passes through it.

- `POST /api/voice/sessions` closes any session a closed tab left open, finds
  or creates the user's assistant, opens a voice-modality conversation and a
  voice session, and returns a LiveKit join token. The token's `roomConfig`
  dispatches the `mindos` agent when the browser joins, so the start path has
  no extra network call.
- `POST /api/voice/sessions/{id}/active` and `/end` record what only the
  browser can see: the agent arriving and the conversation ending. Ending is
  idempotent because several things can end a session at once.
- `GET /api/voice` reports whether the transport is configured. The client
  hides the microphone when it is not.

Three guards keep the slice honest under real use:

- **Rate limit.** `POST /api/voice/sessions` allows `Voice:SessionStartLimit`
  starts per user per `Voice:SessionStartWindow` (default 10 per 10 minutes).
  Every start dispatches an agent that bills speech and model minutes, so the
  limit sits at the HTTP edge: a refused request touches no database. It is
  partitioned per user, not per IP address. Refusals are a 429 with code
  `voice.rate_limited` and a `Retry-After` header.
- **Worker reports.** The worker posts each reply's end-to-end latency and
  whether it was interrupted to `/api/internal/voice/sessions/{id}/turns`, and
  the room closing to `/end`. These routes are authenticated by
  `X-Internal-Token`, compared in constant time against `Voice:InternalToken`.
  With no token configured they answer 404. This is what fills the session's
  turn count, interruption count and mean first-audio time.
- **Sweeper.** `VoiceSessionSweeper` runs every `Voice:SweepInterval`. It
  closes sessions stuck connecting past `Voice:ConnectTimeout` and any open
  session older than `Voice:MaxSessionDuration`, in bounded batches. Closing is
  idempotent, so running several instances is harmless.

All four ways a session can close (the user, the worker, a superseding start
and the sweeper) go through one helper, `CloseWithConversationAsync`. The first
reason recorded stands.

The token is signed by hand with HMAC-SHA256 instead of through IdentityModel.
The local `livekit-server --dev` secret is shorter than IdentityModel's HS256
minimum, and LiveKit's nested grant JSON has to be exact. Both are pinned by
`LiveKitVoiceTransportTests`.

The conversation itself is the agent in `MindOs.Voice`, which operates the app
through the user's browser. See `MindOs.Voice/README.md`.
