# MindOS documentation

Two sets of documents live here, describing two systems.

## The restructured platform

These describe `MindOs.Service` and `MindOs.UI` as they are being built. Start here.

| | |
|---|---|
| [01 — Overview](01-overview.md) | What the system is, the two projects, how a request flows through it |
| [02 — Backend architecture](02-backend.md) | Clean Architecture, vertical slices, CQRS, the behaviour pipeline |
| [03 — Frontend architecture](03-frontend.md) | Atomic design, feature folders, the design-token system |
| [04 — Data model](04-data-model.md) | The 34 aggregates, how they map, pgvector |
| [05 — Authentication](05-authentication.md) | OAuth, tokens, sessions, idle timeout |
| [06 — Realtime](06-realtime.md) | SignalR hubs, the event contract, delta handling |
| [07 — Conventions](07-conventions.md) | Naming, analysers, testing, the quality gate |
| [08 — Decisions](08-decisions.md) | Why things are the way they are, including the rejected options |
| [09 — Local development](09-local-development.md) | Setup, migrations, OAuth credentials, troubleshooting |

## The previous implementation

`docs/architecture/` and `docs/ARCHITECTURE.md` describe the NestJS, Next.js and
Python system in `apps/`. They are **not** out of date so much as describing a
different thing: they remain the working specification for every slice that has not
been ported, and for the voice service, which is staying.

Read them when porting a slice. Do not read them for how the .NET code is built —
the two systems share contracts and a data model, not an architecture.

| | |
|---|---|
| [Legacy architecture index](architecture/README.md) | The thirteen-part original set |
| [Local Kubernetes](local-k8s.md) | The legacy container workflow |

---

## A note on these documents

They explain *why*, not *what*. What the code does is best read from the code, which
is commented for that purpose. These cover the decisions a reader cannot recover by
reading a file — the options that were rejected, the constraints that forced a
choice, and the failures that would otherwise be rediscovered the hard way.
