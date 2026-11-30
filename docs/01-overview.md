# 01 — Overview

MindOS is a self-hostable AI second brain. An agent works against your own content —
notes, documents, files, remembered facts — and reports what it is doing through a
live Mission Control HUD.

This document covers the shape of the system. The two that follow cover each half in
detail.

---

## Two projects

```
MindOs.Service/     .NET 10, PostgreSQL, Redis
MindOs.UI/          React 19, Vite, Tailwind
```

They are separate deployables with one contract between them: HTTP under `/api` and
SignalR under `/hubs`. Neither shares code with the other. The contract is duplicated
rather than generated — the C# DTOs and the TypeScript interfaces are written twice —
and [08 — Decisions](08-decisions.md#duplicating-the-contract) explains why that is
deliberate.

A third process, `MindOs.Voice`, stays in Python. It is the LiveKit Agents worker and
has no .NET equivalent. It holds the spoken conversation and operates the app by
sending commands to the user's browser tab; see [MindOs.Voice/README.md](../MindOs.Voice/README.md).

---

## How a request flows

```
Browser
  │  HTTP /api/missions/{id}/advance
  ▼
Endpoint                      MindOs.Service.Api
  │  builds a command from the route and body
  ▼
IDispatcher                   MindOs.Service.Application
  │  resolves the handler, runs the behaviour pipeline
  │    → logging   (outermost)
  │    → validation
  │    → caching   (queries only)
  ▼
Handler                       MindOs.Service.Application
  │  loads the aggregate, calls a method on it, commits
  ▼
Repository  ──► EF Core ──► PostgreSQL
  │
  ▼
IMissionNotifier ──► SignalR hub ──► every client watching that mission
```

Four things are worth drawing out of that.

**The endpoint does almost nothing.** It binds a request, dispatches a command, and
maps a `Result` to a status code. No business logic, no data access, no error
construction. This is what lets the same handler be driven from a test, a hub, or a
future background worker without being rewritten.

**Cross-cutting concerns are applied once.** Validation, logging and caching are
pipeline behaviours wrapped around every handler, not calls repeated per endpoint.
Adding one is a single registration.

**The domain decides, the handler orchestrates.** `mission.Advance(...)` holds the
rule about what advancing means. The handler loads, calls, commits and pushes. A
handler that implemented the rule itself would be a transaction script with extra
layers.

**Realtime happens after the commit.** The notifier fires once the transaction has
landed. Pushing earlier would let a client render a change the database rolled back.

---

## How state reaches the HUD

The HUD is not polled. It is pushed to.

```
On connect   GET /api/missions/active      full snapshot
             hub: mission:snapshot          full snapshot (recovery path)

Thereafter   hub: mission:patch             header changed
             hub: mission:phase             pipeline advanced
             hub: mission:objective         one objective moved
             hub: mission:metric            one gauge sampled
             hub: mission:event             one log line
             hub: mission:signal            one signal changed
```

Deltas are folded into the TanStack Query cache by pure reducer functions. The cache
is the only store — a component never holds a second copy of mission state, which is
how a HUD ends up showing one value in the gauge and another in the header.

The snapshot query is deliberately `staleTime: Infinity`. Once loaded, the hub keeps
it current; refetching on a timer would pull a whole mission to learn what a delta
already said.

---

## What the restructure preserved

The rewrite is not a redesign. Three things were carried across unchanged because
changing them would have broken the client or the data:

- **The HTTP routes.** `/api/missions`, `/api/missions/active`, `/api/auth/refresh`
  and the rest are the paths the previous API served.
- **The realtime event names.** `mission:snapshot`, `chat:token`, `agent:ask` — all
  verbatim, including their inconsistent separators. [06 — Realtime](06-realtime.md)
  explains why they were not normalised.
- **The design tokens.** The HUD's palette, type ramp, motion primitives and panel
  recipes are the previous client's, down to the HSL channel values.

What did change is covered in [08 — Decisions](08-decisions.md).

---

## What is not built yet

Chat, the agent runtime, memory, tools, MCP, the knowledge graph, background jobs,
and the embeddings/RAG service. Their domain entities exist in
`MindOs.Service.Domain` and their tables exist in the database; what is missing is
the application and API layers on top.

The previous implementation in `apps/api` and `apps/ai` is the specification for
them. See [the legacy architecture set](architecture/README.md).
