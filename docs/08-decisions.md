# 08 — Decisions

Why things are the way they are, including what was rejected. Each entry records the
constraint, the choice, and the cost accepted.

---

## Voice stays in Python

**Constraint.** `MindOs.Voice` is built on the LiveKit *Agents* framework with the
`silero` VAD and `turn-detector` plugins. That framework ships for Python and Node
only — there is no .NET Agents SDK.

**Decision.** Voice stays Python. `MindOs.Service` never calls it directly. Starting
a session signs a LiveKit join token whose `roomConfig` dispatches the agent when
the browser joins. The agent then operates the app through RPC to the user's tab,
so every action runs through the UI's own validation and confirmations.

**Rejected.** Porting it would mean hand-writing a VAD and turn-detection pipeline.
That is not a port; it is rebuilding a solved problem badly, and voice interruption
quality would regress in ways that are hard to measure and obvious to use.

**Cost.** The platform remains two runtimes. Accepted: it was already two, and the
boundary, a signed token and a documented RPC contract
(`MindOs.UI/src/features/voice/lib/protocol.ts` ↔ `MindOs.Voice/app/protocol.py`),
is narrower than the HTTP surface it replaced.

---

## The AI service moves to .NET

Embeddings, RAG and chunking move into `MindOs.Service` using the Google GenAI .NET
SDK with pgvector through Npgsql. `apps/ai` is already behind a port interface
(`ai.port.ts`), so this is close to a drop-in swap.

**Cost.** Chunking and ranking behaviour must be re-validated against the current
output rather than assumed. Not yet done — the slice is not ported.

---

## A fresh schema, not the Prisma-shaped one

**Constraint.** The previous schema was Prisma-shaped: `text` primary keys holding
UUID strings, quoted camelCase columns, and `timestamp(3) without time zone` holding
UTC values.

**Decision.** Generate an idiomatic schema — `uuid` keys, `snake_case`, `timestamptz`
— and migrate.

**Rejected.** Mapping EF onto the existing shape. It would have needed a
`HasColumnName` on every property and a value converter on every key, and it would
have preserved the naive-timestamp hazard permanently.

**Cost.** A migration that rewrites every table. This was agreed before it was
written, because it is not reversible by a code change.

---

## Text enums, not native PostgreSQL enums

Covered in [04 — Data model](04-data-model.md#why-text-and-not-native-postgresql-enums).
The decisive factor: adding a member to a PostgreSQL enum cannot run inside a
transaction, which makes every future enum change a migration hazard.

---

## A hand-written dispatcher

**Constraint.** MediatR moved to a commercial licence.

**Decision.** Write the dispatcher. It is about 200 lines and exposes exactly the
three methods this codebase uses; notifications and streaming were left out because
nothing needs them and SignalR already covers server push.

**Rejected.** Injecting typed handlers directly into endpoints. It needs no
reflection, but the behaviour pipeline would then have to be applied by decorating
every registration, and an endpoint would name its handler — making handler types
part of the presentation layer's vocabulary.

**Cost.** One reflective step to bridge an interface-typed request to a
concrete-typed handler. Paid once per request type and cached as a closed generic
adapter, so steady state is a dictionary lookup and a virtual call.

---

## `@theme inline`, not `@theme`

**Constraint.** The HUD re-tints from a single CSS variable write. That is how a
mission applies its own accent.

**Decision.** Declare the colour tokens in `@theme inline`.

**Why it matters.** A custom property's value is substituted in the scope where it
is *declared*. Plain `@theme` emits `--color-accent2: hsl(var(--accent-hsl))`
resolved at `:root`, so overriding `--accent-hsl` lower in the tree would change
nothing — the inherited value is already resolved. `inline` substitutes the
declaration into the utility itself, so `bg-accent2` compiles to
`hsl(var(--accent-hsl))` and resolves at the element using it.

**Verified**, not assumed: setting `--accent-hsl` to amber at runtime re-tinted the
corner brackets, the wordmark accent, the orb, the ground wash and the status dots
together.

---

## Duplicating the contract

**Decision.** The C# DTOs and the TypeScript interfaces are written twice rather
than generated from one source.

**Rejected.** Generating TypeScript from the OpenAPI document. It would remove the
duplication, but it couples the client build to the server build and produces types
shaped by the generator rather than by what the client needs.

**Cost.** Two definitions that can drift. Mitigated by the enum parity test, which
locks the wire format, and by the fact that the HUD's integration surface is small
and fully exercised.

**Revisit** when a third consumer appears. For two, hand-written types that read
well are worth more than a generator.

---

## Access token in memory, refresh token in a cookie

Covered in [05 — Authentication](05-authentication.md). The cost is explicit: a page
reload starts with no access token until the first refresh returns, which is why
`initialising` is a distinct auth state rather than a flavour of signed-out.

---

## Revocation is checked only at refresh

**Decision.** Access tokens are validated by signature alone. Revocation, absolute
expiry and the idle timeout take effect at the next refresh.

**Cost, stated plainly.** A revoked session keeps working for up to one
access-token lifetime — 15 minutes. That is why the lifetime is short.

**Rejected.** Checking revocation per request, which means a cache or database read
on every API call.

---

## The snapshot is not cached; the list is

**Decision.** `ListMissionsQuery` is cached for two minutes. `GetMissionSnapshotQuery`
is not, despite being the most expensive read in the feature.

**Why.** An active mission changes several times a second. An entry would be stale
before it was written, and evicting it on every gauge sample would cost more than
the query it replaced. The list changes only when a mission is created, renamed or
deleted.

---

## One live mission per user

Creating a second mission while one is live is refused with
`mission.already_running`. The HUD renders exactly one, and single-objective focus
is the product's premise, so a second is refused rather than queued.

---

## What the tests have caught

Two real bugs, both found by the integration tests against a real database, and
neither findable by unit tests over hand-built fixtures.

### EF treated domain-assigned keys as store-generated

**Symptom.** Linking a second provider account to an existing user failed with a
concurrency exception.

**Cause.** EF emitted an `UPDATE` for the new `user_accounts` row instead of an
`INSERT`. With the default `ValueGeneratedOnAdd` on a Guid key, EF reads "key already
set" as "row already exists". The aggregates mint their own UUID v7, so the key is
always set.

**Tell.** `created_at = 0001-01-01` in the generated SQL — the audit interceptor had
also skipped it, because it only stamps `Added` entities.

**Fix.** Declare every Guid primary key `ValueGeneratedNever()` in one convention.
No migration needed: it changes EF's behaviour, not the schema.

### Phase advance relied on an unordered collection

**Symptom.** After advancing, the second phase was still `Pending`.

**Cause.** `Mission.Advance` picked the next pending phase with `List.Find`, which
returns the first match in the *backing list's* order — and EF gives no order
guarantee without an `ORDER BY`. Advancing could activate the fourth phase after the
first, skipping two.

`ActivePhaseIndex` had the same latent fault: it indexed the unordered collection
while the DTO was sorted by ordinal, so the index could point at a different phase
than the one running.

**Fix.** `NextPendingPhase()` orders by ordinal explicitly; `ActivePhaseIndex`
computes its position in ordinal order; and an `ActivePhase` property means callers
stop indexing the collection at all.

**The general lesson.** Both bugs are about trusting collection order that nothing
guarantees. A unit test building the phases in order would pass every time.

---

## Known gaps

Honest list of what is not right yet.

- **Cache invalidation on mission delete is correct by accident.** Delete evicts the
  user prefix, and the list key happens to live under it. It should evict the list
  key explicitly. Worth tightening when the next slice touches caching.
- **`Application.Tests` covers the behaviours, not the handlers.** The handlers are
  covered for real by the integration tests. It needs filling out when a handler has
  logic worth isolating from a database.
- **Replay detection tracks one generation**, not a full token family.
- **The identity rail is derived, not read from the agent.** `MissionSnapshotBuilder`
  builds the callsign and specs from the mission and configuration because the agent
  slice is not ported. The shape it returns will not change when it is.
- **TypeScript is a major version behind** because `typescript-eslint` does not
  support 7 yet.
