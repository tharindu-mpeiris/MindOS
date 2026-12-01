<div align="center">

# MindOS

**A self-hostable AI second brain, with a live Mission Control HUD and a voice agent you can talk to like a person.**

![.NET](https://img.shields.io/badge/.NET-10-512BD4?logo=dotnet&logoColor=white)
![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-6.0-3178C6?logo=typescript&logoColor=white)
![Python](https://img.shields.io/badge/Python-3.11+-3776AB?logo=python&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16%20%2B%20pgvector-4169E1?logo=postgresql&logoColor=white)
![Redis](https://img.shields.io/badge/Redis-7-DC382D?logo=redis&logoColor=white)
![LiveKit](https://img.shields.io/badge/LiveKit-Agents%201.9-FF6352)
![Gemini](https://img.shields.io/badge/Google-Gemini-8E75B2?logo=googlegemini&logoColor=white)

[Overview](#overview) •
[Architecture](#architecture) •
[Tech stack](#tech-stack) •
[Getting started](#getting-started) •
[Configuration](#configuration) •
[Quality](#quality-gate) •
[Docs](#documentation)

</div>

---

## Overview

MindOS is an AI assistant with long-term memory, retrieval over your own content, and a
real-time **Mission Control** heads-up display. It tracks one focused mission at a time
through a five-phase pipeline: Recon → Scan → Analyze → Execute → Report.

Its **voice agent** holds a natural spoken conversation and operates the app for you:

> *"Evening, Jane. You're halfway through recon — want to keep going?"*
> *"Yeah — mark the second one done and move on."*
> *"Done. You're on the scan phase now."*

### Highlights

- **Human-feeling voice.** Semantic turn detection, adaptive barge-in that ignores "mhm",
  noise cancellation, and audio buffered from the moment the mic opens. Fillers cover slow
  steps, and the greeting knows your local time of day.
- **Voice drives the app.** Every agent action runs in your browser through the UI's own
  code, so validation, confirmations and permissions are exactly those of a mouse click.
  Destructive steps need a spoken "yes"; secret fields can't be typed by voice.
- **Live HUD.** Mission state streams over SignalR as deltas into a single TanStack Query
  cache, with no second client store.
- **Production-grade backend.** Clean Architecture, DDD aggregates, vertical slices, CQRS
  with a behaviour pipeline, results instead of exceptions, and integration tests against
  real PostgreSQL and Redis.
- **Secure by default.** OAuth (Google and Microsoft), short-lived JWTs held only in
  memory, rotating http-only refresh cookies with replay detection, and an idle timeout.

---

## Architecture

### System overview

```mermaid
flowchart LR
    U(("User"))

    subgraph Client["Browser — MindOs.UI"]
        UI["React 19 SPA<br/>Mission Control HUD"]
        VD["Voice dock<br/>LiveKit client + command executor"]
    end

    subgraph Server["MindOs.Service — .NET 10"]
        API["ASP.NET Core<br/>Minimal APIs"]
        HUB["SignalR hubs"]
        APP["Application<br/>CQRS + pipeline"]
        DOM["Domain<br/>34 aggregates"]
        INF["Infrastructure<br/>EF Core · Redis · Gemini · LiveKit tokens"]
    end

    subgraph Voice["MindOs.Voice — Python"]
        AG["LiveKit Agent<br/>VAD · STT · LLM · TTS"]
    end

    LK[["LiveKit Cloud<br/>WebRTC SFU"]]
    PG[("PostgreSQL 16<br/>+ pgvector")]
    RD[("Redis 7")]
    GM[["Google Gemini"]]

    U --> UI
    U <-. "speech" .-> VD
    UI -- "REST /api" --> API
    UI <-- "WebSocket /hubs" --> HUB
    API --> APP --> DOM
    APP --> INF
    HUB --> APP
    INF --> PG
    INF --> RD
    INF --> GM
    VD <-- "audio + RPC" --> LK
    LK <-- "audio + RPC" --> AG
    LK -. "LiveKit Inference<br/>STT · LLM · TTS" .-> AG
    AG -. "turn stats · session end" .-> API
```

The three processes have strict roles:

| Process | Owns | Never does |
|---|---|---|
| **MindOs.Service** | Domain rules, persistence, auth, session lifecycle, signing LiveKit join tokens | Touch audio |
| **MindOs.UI** | Rendering, client state, *executing* every voice command | Hold a long-lived credential |
| **MindOs.Voice** | Listening, deciding, speaking | Touch the app or database directly |

### Backend: Clean Architecture with vertical slices

Layers are **projects**, and the dependency arrow is enforced by project references.
Features are **folders inside each layer**, so adding one touches one folder per layer.

```mermaid
flowchart TB
    API["<b>MindOs.Service.Api</b><br/>Endpoints · SignalR hubs · auth schemes · rate limiting · composition root"]
    INF["<b>MindOs.Service.Infrastructure</b><br/>EF Core/PostgreSQL · Redis · Gemini client · LiveKit token issuer · background sweeper"]
    APP["<b>MindOs.Service.Application</b><br/>Commands/queries · handlers · ports · Logging → Validation → Caching pipeline"]
    DOM["<b>MindOs.Service.Domain</b><br/>Aggregates · value objects · enums · Result/DomainError<br/><i>zero package references</i>"]

    API --> INF --> APP --> DOM
```

A request flows **endpoint → dispatcher → pipeline → handler → repository → unit of work**:

```mermaid
sequenceDiagram
    autonumber
    participant C as Client
    participant E as Endpoint
    participant D as Dispatcher
    participant P as Pipeline<br/>(log · validate · cache)
    participant H as Handler
    participant R as Repository / UoW
    participant DB as PostgreSQL

    C->>E: POST /api/missions
    E->>D: SendAsync(CreateMissionCommand)
    D->>P: behaviours, outermost first
    P->>H: valid request
    H->>R: load aggregate · apply domain rules
    R->>DB: SaveChanges, then publish domain events
    H-->>E: Result<MissionSnapshotDto>
    E-->>C: 201 Created or RFC 9457 problem details
```

**Key decisions:**
- A hand-written dispatcher replaces MediatR, which moved to a commercial licence. It
  makes one reflective call per request type and caches it.
- Handlers return `Result<T>`. Expected failures, such as not-found or validation, never
  throw, and exactly one function maps an error type to an HTTP status.
- Repositories never expose `IQueryable`, so every query a feature can make is visible
  in its repository.
- Timestamps come from one injected clock, applied by an EF interceptor.

### Frontend: atomic design with feature folders

```mermaid
flowchart LR
    subgraph components["components/ — presentational only"]
        A["atoms"] --> M["molecules"] --> O["organisms"] --> T["templates"] --> PG["pages"]
    end
    subgraph features["features/ — talks to the server"]
        F1["auth"]
        F2["mission"]
        F3["voice"]
    end
    F1 & F2 & F3 -- "containers pass props" --> PG
    F2 -- "TanStack Query cache<br/>+ SignalR deltas" --> F2
```

Pages are pure functions of their props, and containers own the data. The HUD's live
state lives in the TanStack Query cache and is patched by SignalR deltas. The whole
interface re-tints from one CSS variable (`--accent-hsl`).

### Voice: a conversation that operates the app

```mermaid
sequenceDiagram
    autonumber
    actor User
    participant UI as Browser (MindOs.UI)
    participant S as MindOs.Service
    participant LK as LiveKit
    participant A as Agent (MindOs.Voice)
    participant G as Gemini 2.5 Flash<br/>(LiveKit Inference)

    User->>UI: Ctrl+Space
    UI->>S: POST /api/voice/sessions (rate-limited)
    S-->>UI: join token, with agent dispatch embedded
    UI->>LK: join room + publish mic (pre-connect buffer)
    LK->>A: dispatch "mindos" agent
    A->>UI: RPC screen (what is the user looking at?)
    A->>User: "Evening, Jane. Pick up the recon sweep?"
    User->>A: "Mark the second one done and move on"
    A->>G: transcript + live screen context
    G-->>A: tool call app_action(mission.set_objective)
    A->>UI: RPC mindos.command
    UI->>UI: validate → run via app's own mutation
    UI-->>A: result + fresh screen
    A->>User: "Done — you're on the scan phase now."
    A-->>S: turn stats (latency, interrupted) via internal token
```

**What makes it feel human:**

| Concern | How |
|---|---|
| When to speak | Semantic end-of-turn detection waits through "um…"; dynamic endpointing |
| Being interrupted | Adaptive barge-in; "mhm" or "yeah" is a backchannel, not an interruption; resumes after a false interruption |
| Dead air | Soft typing sounds while thinking; a short "one sec" only when a step is slow |
| First words | The browser buffers audio from mic-open; the agent replays it on join |
| Noise | Background voice cancellation on LiveKit Cloud |
| Grounding | Every turn starts with the current screen and a plain-language app state |
| Recognition | STT biased toward the app's vocabulary and names learned in the conversation |
| Style | Short replies, varied acknowledgements, never reads out lists, greets by local time |
| Endings | "Still there?" after a silence, then a polite goodbye before hanging up |

**What keeps it safe and correct:**

| Guard | Where |
|---|---|
| Destructive controls and actions need `confirmed` after a spoken yes | Browser (enforced even if the model forgets) |
| Secret fields refuse voice typing | Browser |
| Every RPC payload strictly validated; unknown fields refused | Browser `parseVoiceCommand`, worker pydantic (strict) |
| One shared contract tested from both sides | `contracts/voice-protocol.examples.json` |
| Per-user session-start rate limit | API edge (429 `voice.rate_limited`) |
| Abandoned sessions closed automatically | Background sweeper |

---

## Tech stack

### Backend — `MindOs.Service`

| Area | Technology |
|---|---|
| Runtime | .NET 10, C# latest, nullable enabled, warnings as errors, analysers at `latest-recommended` |
| Web | ASP.NET Core minimal APIs, SignalR, built-in rate limiting, RFC 9457 problem details |
| API docs | OpenAPI and Scalar 2.18 (development only) |
| Persistence | EF Core 10, Npgsql 10, PostgreSQL 16, pgvector (`vector(768)`), snake_case naming conventions |
| Caching | Redis 7 via StackExchange.Redis 3.4 (opt-in, per-user query caching) |
| Validation and mapping | FluentValidation 12, Riok.Mapperly 4.3 (source-generated) |
| Auth | OpenID Connect (Google, Microsoft), JWT bearer, rotating refresh tokens with replay detection |
| AI | Google Gemini over HTTP with resilience, a per-model rate limiter and budgets |
| Voice transport | LiveKit join tokens signed with HMAC-SHA256, agent dispatch via `roomConfig` |
| Observability | Serilog, OpenTelemetry (OTLP, ASP.NET Core, HTTP, runtime, Npgsql) |
| Testing | xUnit v3, Shouldly, NSubstitute, Testcontainers (PostgreSQL and Redis), WebApplicationFactory |

### Frontend — `MindOs.UI`

| Area | Technology |
|---|---|
| Framework | React 19, React Router 7 |
| Language | TypeScript 6 (`strict`, `exactOptionalPropertyTypes`, `noUncheckedIndexedAccess`, `erasableSyntaxOnly`) |
| Build | Vite 8 (Rolldown), lazy-loaded LiveKit chunk |
| Server state | TanStack Query 5, one cache for REST and live deltas |
| Realtime | @microsoft/signalr 10, livekit-client 2.23 |
| Styling | Tailwind CSS 4 (CSS-first theme), class-variance-authority, design tokens |
| Auth | Google Identity Services, MSAL Browser 5; access token held in memory only |
| Quality | ESLint 10 with typescript-eslint `strictTypeChecked` (type-aware) |

### Voice agent — `MindOs.Voice`

| Area | Technology |
|---|---|
| Framework | LiveKit Agents 1.9 (Python 3.11+) |
| Speech pipeline | Silero VAD, LiveKit turn detector, adaptive interruption, preemptive generation |
| Models | Same as QA Studio, all via LiveKit Inference: `google/gemini-2.5-flash` (LLM), `deepgram/nova-3` (STT), `cartesia/sonic-2` (TTS). One LiveKit key bills all three |
| Audio | LiveKit noise cancellation (BVC), background "thinking" audio |
| Quality | Ruff, mypy `--strict`, pytest, pydantic (strict contract validation) |

### Infrastructure

| Area | Technology |
|---|---|
| Containers | Docker Compose project `mindos`: multi-stage images for the API (aspnet:10.0, non-root), an EF migration bundle, the UI (nginx-unprivileged) and the voice agent (python:3.12-slim) |
| Media | LiveKit Cloud, or self-hosted `livekit-server` |
| CI | GitHub Actions |
| Deployment (legacy stack) | Kubernetes manifests, Terraform (EKS, RDS) |

---

## Repository structure

```
MindOS/
├── MindOs.Service/              .NET 10 backend
│   ├── src/
│   │   ├── MindOs.Service.Api/             endpoints, hubs, auth, rate limiting, Program.cs
│   │   ├── MindOs.Service.Application/     Features/<Slice>/{Commands,Queries,Dtos,Ports}
│   │   ├── MindOs.Service.Domain/          Features/<Aggregate>/, Common/, Enums/
│   │   └── MindOs.Service.Infrastructure/  Persistence/, Caching/, Ai/, Voice/, Authentication/
│   └── tests/                   Domain · Application · Infrastructure · Integration
│
├── MindOs.UI/                   React 19 client
│   ├── src/components/          atoms → molecules → organisms → templates → pages
│   ├── src/features/            auth/ · mission/ · voice/  (api, components, hooks, lib)
│   └── scripts/                 check-voice-contract.ts
│
├── MindOs.Voice/                Python voice agent
│   ├── app/                     main · session · persona · assistant · browser · protocol · telemetry
│   └── tests/
│
├── contracts/                   cross-language contracts (voice RPC examples)
├── docs/                        architecture documentation — start at docs/README.md
├── docker/ · docker-compose.yml the full stack as the `mindos` Compose project
│
├── apps/ · packages/            legacy NestJS / Next.js stack — the spec for slices not yet ported
└── infra/                       legacy Kubernetes and Terraform
```

---

## Getting started

### Quick start with Docker (recommended)

Everything runs in containers under the **`mindos`** Compose project: PostgreSQL, Redis,
a one-shot migrator, the API, the web client and the voice agent.

```bash
cp .env.example .env    # set AUTH_SIGNING_KEY, GOOGLE_CLIENT_ID, and the LiveKit and Gemini keys
docker compose up -d --build
```

| Container | Image | URL / port | Role |
|---|---|---|---|
| `mindos-ui` | `mindos/ui:local` | http://localhost:5173 | nginx serving the SPA; proxies `/api` and `/hubs` |
| `mindos-service` | `mindos/service:local` | http://localhost:5080 | ASP.NET Core API, SignalR, background sweeper |
| `mindos-migrate` | `mindos/migrate:local` | runs once, then exits | Applies EF Core migrations before the API starts |
| `mindos-voice` | `mindos/voice:local` | outbound to LiveKit | Voice agent worker |
| `mindos-postgres` | `pgvector/pgvector:pg16` | 5432 | Database (volume `mindos_postgres_data`) |
| `mindos-redis` | `redis:7-alpine` | 6379 | Cache (volume `mindos_redis_data`) |

Startup order is enforced by health checks: postgres → migrate (must succeed) → service
(healthy on `/health`) → ui and voice.

```bash
docker compose ps                 # status and health
docker compose logs -f service    # follow one container
docker compose down               # stop; data stays in the named volumes
```

To run the apps from your IDE instead, start only the data plane with
`docker compose up -d postgres redis` and follow the steps below.

### Prerequisites

| Tool | Version | Needed for |
|---|---|---|
| .NET SDK | 10.0 | MindOs.Service |
| Node.js | 20.19+ (22.18+ to run the contract check) | MindOs.UI |
| Docker | recent | PostgreSQL, Redis, integration tests |
| Python | 3.11+ | MindOs.Voice (optional) |
| LiveKit project | Cloud or self-hosted | Voice (optional) |

### 1. Start PostgreSQL and Redis

```bash
docker compose up -d postgres redis
```

### 2. Run the API

```bash
cd MindOs.Service
dotnet user-secrets set "Authentication:Google:ClientSecret" "<secret>" --project src/MindOs.Service.Api
dotnet run --project src/MindOs.Service.Api
```

The API runs at `http://localhost:5080` and applies migrations as described in
[docs/09-local-development.md](docs/09-local-development.md). Interactive API docs are
at `/scalar/v1` in development.

### 3. Run the web client

```bash
cd MindOs.UI
cp .env.example .env.local      # set VITE_GOOGLE_CLIENT_ID and/or VITE_MICROSOFT_CLIENT_ID
npm install
npm run dev
```

Open `http://localhost:5173`. The dev server proxies `/api` and `/hubs` to the API, so the
refresh cookie stays first-party.

### 4. Run the voice agent (optional)

```bash
cd MindOs.Voice
python -m venv .venv && source .venv/bin/activate   # Windows: .venv\Scripts\activate
pip install -e ".[dev]"
python -m app.main download-files                    # model weights, once
python -m app.main dev
```

Then press **Ctrl+Space** in the app and start talking.

---

## Configuration

Secrets are **never committed**. Use `.env` (ignored), `dotnet user-secrets`, or
environment variables (`Section__Key` for .NET).

### MindOs.Service (`appsettings.json` / user-secrets / env)

| Key | Purpose |
|---|---|
| `Database:ConnectionString` | PostgreSQL connection |
| `Cache:ConnectionString` | Redis connection |
| `Authentication:SigningKey` | JWT signing key (≥ 32 bytes) |
| `Authentication:Google:ClientId` / `ClientSecret` | Google sign-in |
| `Authentication:Microsoft:ClientId` / `ClientSecret` / `Tenant` | Microsoft sign-in |
| `Gemini:ApiKey` | Model calls; optional, model-backed features degrade without it |
| `Voice:Url` / `ApiKey` / `ApiSecret` | LiveKit; voice is hidden when empty |
| `Voice:InternalToken` | Shared secret for worker telemetry; equals `INTERNAL_SERVICE_TOKEN` |
| `Voice:SessionStartLimit` / `SessionStartWindow` | Per-user start rate limit (default 10 per 10 min) |
| `Voice:ConnectTimeout` / `MaxSessionDuration` / `SweepInterval` | Abandoned-session sweeper |

### MindOs.Voice (repo-root `.env`)

| Variable | Purpose |
|---|---|
| `LIVEKIT_URL` / `LIVEKIT_API_KEY` / `LIVEKIT_API_SECRET` | Worker registration |
| `LLM_MODEL` / `STT_MODEL` / `TTS_MODEL` | Optional overrides; defaults match QA Studio (`google/gemini-2.5-flash`, `deepgram/nova-3`, `cartesia/sonic-2`) |
| `INTERNAL_SERVICE_TOKEN` | Reports turn stats and session ends to the API |
| `SERVICE_URL` | MindOs.Service base URL (default `http://localhost:5080`) |

### MindOs.UI (`.env.local`)

| Variable | Purpose |
|---|---|
| `VITE_API_BASE_URL` | Empty in development (uses the Vite proxy) |
| `VITE_GOOGLE_CLIENT_ID` / `VITE_MICROSOFT_CLIENT_ID` | Public OAuth client ids, never secrets |

---

## Quality gate

Every project builds clean. There is no "known warnings" list and no rule suppression.

```bash
# Backend: build, then 188 tests (Docker must be running for Testcontainers)
cd MindOs.Service && dotnet build && dotnet test

# Frontend: types, type-aware lint, production build, voice contract
cd MindOs.UI && npm run typecheck && npm run lint && npm run build && npm run test:contract

# Voice agent: lint, strict types, 57 tests
cd MindOs.Voice && ruff check . && mypy app && pytest -q
```

| Suite | What it proves |
|---|---|
| Domain tests | Pure rules: session expiry, replay detection, turn state machine, enum wire parity |
| Application tests | Pipeline behaviours: validation short-circuit, result construction |
| Integration tests | Real PostgreSQL + Redis with the real migrations: handlers, mapping, realtime pushes, HTTP rate limit and internal-token checks |
| Voice contract | Browser and worker accept and refuse exactly the same commands |

---

## Security

- **Tokens.** The access token lives in memory only. The refresh token is an http-only
  cookie scoped to `/api/auth`, rotated on every use, and reuse revokes the session.
- **Ownership.** Every repository read takes the owner id explicitly. Another user's data
  is reported as *not found*, never *forbidden*.
- **Voice.** LiveKit keys never reach the browser, which only gets a short-lived,
  single-room join token. Internal endpoints use a constant-time token comparison and
  return 404 when unconfigured. Session starts are rate-limited per user.
- **Agent actions.** These run through the UI's own handlers. Destructive actions need
  a spoken confirmation, enforced in the browser, and secret fields reject voice input.
- **Logging.** Request type and error code only, never request contents (notes,
  transcripts, token hashes).

---

## Project status

| Area | Status |
|---|---|
| Domain model (34 aggregates), persistence, pgvector | ✅ Complete |
| Authentication (OAuth, JWT, refresh rotation, idle timeout) | ✅ Complete |
| Mission Control (REST, SignalR, HUD) | ✅ Complete |
| Voice: live conversation that operates the app | ✅ Complete |
| Chat, agent runtime, memory, RAG, tools, MCP, graph | 🔄 Spec in `apps/`, being ported to .NET |
| Background jobs | 🔄 Spec in `apps/worker`, not yet ported |

The voice agent currently reasons with `google/gemini-2.5-flash` through LiveKit Inference, the same model as QA Studio. When the agent runtime is ported,
voice will route through it to gain memory, retrieval and server-side tools.

---

## Documentation

| Document | Topic |
|---|---|
| [01 — Overview](docs/01-overview.md) | The system and how a request flows |
| [02 — Backend](docs/02-backend.md) | Clean Architecture, slices, CQRS, the voice slice |
| [03 — Frontend](docs/03-frontend.md) | Atomic design, feature folders, voice integration |
| [04 — Data model](docs/04-data-model.md) | The 34 aggregates and pgvector |
| [05 — Authentication](docs/05-authentication.md) | OAuth, tokens, sessions |
| [06 — Realtime](docs/06-realtime.md) | SignalR hubs and the delta contract |
| [07 — Conventions](docs/07-conventions.md) | Naming, analysers, testing, the quality gate |
| [08 — Decisions](docs/08-decisions.md) | Why things are as they are, with rejected options |
| [09 — Local development](docs/09-local-development.md) | Setup and troubleshooting |
| [MindOs.Voice](MindOs.Voice/README.md) | The voice agent in depth |

## Contributing

1. Follow the existing slice layout: a feature touches one folder per layer.
2. Keep the quality gate green. Do not suppress analysers or lint rules.
3. Write comments that explain **why**, not what; public C# members need XML docs.
4. When changing the voice protocol, update `contracts/voice-protocol.examples.json`
   first, then both sides, and run both contract tests.
