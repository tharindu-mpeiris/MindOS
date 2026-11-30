# 07 — Conventions

What is enforced by tooling, and what is enforced by agreement.

---

## The quality gate

Both projects must build clean. There is no "known warnings" list.

```bash
cd MindOs.Service && dotnet build && dotnet test
cd MindOs.UI      && npm run typecheck && npm run lint && npm run build
```

**Backend** — `TreatWarningsAsErrors`, .NET analysers at `latest-recommended`,
`EnforceCodeStyleInBuild` so an IDE style rule is a build error, and
`GenerateDocumentationFile` so every public member needs an XML comment.

**Frontend** — `strict` plus `noUncheckedIndexedAccess`,
`exactOptionalPropertyTypes`, `verbatimModuleSyntax` and `erasableSyntaxOnly`;
ESLint with `strictTypeChecked` and `stylisticTypeChecked`, type-aware.

### Suppression

No `#pragma warning disable`, no `// NOSONAR`, no `eslint-disable`, and no loosening
a rule to make a build pass. Where a rule genuinely does not apply, the exemption is
scoped and explained in config rather than scattered through the code. There are
exactly three:

| Scope | Rule | Why |
|---|---|---|
| `tests/` | `CA1707` | Test methods are `snake_case` so the assertion reads as a sentence. Identifiers in `src/` are public API and stay enforced. |
| `Persistence/Migrations/` | all analysers | `dotnet ef` rewrites these files; hand-formatting would be undone on the next `migrations add`. |
| solution-wide | `CA2007` (`ConfigureAwait`) | Guards against deadlocking a caller with a synchronisation context. ASP.NET Core has none and this solution runs nowhere else, so enforcing it would add ceremony to every `await` for no behavioural gain. |

Each is a statement about the code, not a way past a failure.

---

## Dependencies

**Every version is pinned exactly.** No carets, no ranges. The backend declares them
once in `Directory.Packages.props` via Central Package Management; the frontend
pins exact versions in `package.json`.

Three libraries were chosen against the obvious default because the default moved to
a commercial licence:

| Instead of | We use | |
|---|---|---|
| MediatR | a hand-written dispatcher | ~200 lines, exactly the three methods used |
| AutoMapper | Riok.Mapperly | source generator; compiled, allocation-free, verified at build |
| FluentAssertions | Shouldly | |

One was chosen against "latest" for a hard compatibility reason:

**TypeScript 6.0.3, not 7.0.2.** `typescript-eslint` declares
`typescript >=4.8.4 <6.1.0`. TypeScript 7 would disable type-aware linting entirely.
6.0.3 is the newest version inside that range. Revisit when typescript-eslint
supports 7.

---

## Naming

**C#** — standard .NET conventions. Interfaces `I`-prefixed, private fields
`_camelCase`, file-scoped namespaces, explicit accessibility on everything except
interface members.

**TypeScript** — `kebab-case.ts` files, PascalCase components, camelCase everything
else. Type-only imports are inline (`import { type Foo }`), which
`verbatimModuleSyntax` requires.

**Both** — names say what a thing is for, not what it is made of.
`MissionSnapshotBuilder`, not `MissionHelper`. Two CLR renames exist for collision
reasons and are documented in [04 — Data model](04-data-model.md#naming).

---

## Comments

Comments explain **why**, never what. A comment restating the line below it is
noise; a comment explaining why the obvious approach was rejected is the most
valuable thing in the file.

In practice:

- XML doc comments on every public member — enforced by the compiler.
- `<remarks>` carries the reasoning: the constraint, the rejected alternative, the
  failure mode avoided.
- Inline comments only where the code looks wrong or arbitrary without them — the
  `@theme inline` choice, the single-flight refresh, the per-gauge query loop.
- No change-log comments. Git has that.

The test is whether a reader who disagrees with the code would change their mind
after reading the comment. If the comment only tells them what they can already see,
it does not earn its line.

---

## Testing

Three projects, three jobs.

**`Domain.Tests`** — pure rules. No substitutes, no database, no host. Session
expiry, replay detection, enum parity, the turn state machine. Fast enough to run on
every save.

**`Application.Tests`** — the pipeline behaviours, with substituted collaborators.
Deliberately *not* a mock-heavy restatement of what the integration tests already
cover: the mission and auth handlers are exercised for real there. What belongs here
is the logic the integration tests cannot reach — validation short-circuiting (a
handler is never called when validation fails, so that half is invisible from a
handler test) and `ResultFactory` building the right closed type.

The behaviours are `internal`, since they are resolved by DI rather than called by
name. `InternalsVisibleTo` on the Application project lets the tests reach them.

**`Integration.Tests`** — real PostgreSQL with pgvector and real Redis, via
Testcontainers, applying the actual migrations. They enter at the dispatcher, which
is where the API layer enters too, so they cover the behaviour pipeline, the
handlers, the aggregates, the EF mapping and the realtime pushes in one pass.

Real containers rather than an in-memory provider, because the things most likely to
break are provider-specific — enum conversion, snake_case mapping, `vector(768)`,
filtered unique indexes — and an in-memory database would pass while every one of
them was wrong. It has twice caught bugs that would have shipped; see
[08 — Decisions](08-decisions.md#what-the-tests-have-caught).

Docker must be running for `dotnet test`, since Testcontainers starts its own
PostgreSQL and Redis. Without it the integration tests fail to start their
containers — a failure that looks alarming and is not a regression.

Test names are sentences: `A_session_idle_for_exactly_the_window_is_timed_out`.

---

## Error handling

**Backend** — expected failures are `Result`, unexpected ones are exceptions. A
`DomainError` carries a stable code, and exactly one place maps a classification to
a status. Failures are grouped per feature so a code is defined once.

**Frontend** — `ApiError` carries the server's `code`; callers branch on that, not
on the message. The API client recovers from a 401 transparently; anything that
still surfaces is either a real failure or an ended session.

**Logging** — source-generated `[LoggerMessage]` delegates, not interpolated calls:
the template is parsed at compile time and arguments are not boxed, so an outage
that logs on every request does not also allocate on every request. Log the request
type and the error code, never the request contents — commands carry note bodies,
transcripts and token hashes.

---

## Configuration

Nothing is hard-coded. Every setting is a typed options class validated at startup,
so a missing key stops the process at boot rather than surfacing as a 500 later.

Secrets never go in a committed file. `appsettings.Development.json` holds local
placeholders; production reads `Authentication__SigningKey` and the provider secrets
from the environment.

On the client, only `VITE_`-prefixed variables reach the browser, and everything
there is public the moment the bundle ships. Nothing secret belongs in it.
