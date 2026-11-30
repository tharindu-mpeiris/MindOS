# 04 — Data model

PostgreSQL 16 with `vector` (pgvector), `pg_trgm` and `uuid-ossp`. 34 tables, mapped
with EF Core 10.

---

## Aggregates

An aggregate is a consistency boundary. Only its root gets a repository, which is
what stops a caller mutating a child behind its parent's invariants.

| Feature | Root | Children |
|---|---|---|
| Identity | `User` | `UserAccount`, `UserSettings` |
| | `UserSession` | — |
| | `VerificationToken` | — |
| Missions | `Mission` | `MissionPhase` → `MissionObjective`, `MissionSignal`, `MissionPathNode`, `MissionPathEdge` |
| | `MissionEvent` | — |
| | `MissionMetricSample` | — |
| Conversations | `Chat`, `Message` | — |
| Memories | `Memory` | — |
| Knowledge | `Note`, `FileAsset`, `Document`, `Embedding` | — |
| Agents | `Agent`, `AgentRun`, `AgentSession`, `AgentTurn` | — |
| Voice | `VoiceSession` | — |
| Tools | `ToolExecution` | — |
| Mcp | `McpServer` | — |
| Workspace | `TaskItem`, `CalendarEvent` | — |
| Graph | `GraphNode`, `GraphEdge` | — |
| Security | `Credential`, `AuditLog` | — |
| Telemetry | `TurnMetric` | — |

### Two boundaries worth explaining

**`User` has no navigation to your content.** No notes, no chats, no missions — the
twenty-odd tables that reference a user do so by id. The previous Prisma model put
twenty-one relations on `User`, which made loading a user's entire corpus a single
`include` away. Identity is the aggregate; content references it.

**A mission's log and gauges are their own aggregates.** `MissionEvent` and
`MissionMetricSample` grow without limit while a mission runs. Putting them inside
`Mission` would mean materialising thousands of rows to append one.

---

## Identifiers

Every primary key is a `uuid`, generated in the domain as **UUID v7**
(`Guid.CreateVersion7()`). Time-ordered, so inserts land at the end of the primary
key index instead of scattering across it the way v4 does.

Because the domain mints them, the model declares every Guid key
`ValueGeneratedNever()`. This is not cosmetic — see
[08 — Decisions](08-decisions.md#ef-treated-domain-assigned-keys-as-store-generated).

---

## Enums

31 enums, stored as text in `UPPER_SNAKE_CASE`.

C# members are PascalCase; the wire and storage format is `UPPER_SNAKE`. One
conversion rule serves both, in `EnumWireFormat`, used by the EF value converter and
the JSON converter alike. If they diverged, a value could round-trip through the API
and be written to the database under a different name.

```
C#                 wire / column
MissionPhaseKey.ContextBuild   →   CONTEXT_BUILD
CredentialKind.OAuth2          →   OAUTH2   (explicit — see below)
```

The derived name splits on capitals and upper-cases. `OAuth2` is the case that
forced an override: splitting yields `O_AUTH2`, not the `OAUTH2` the old rows used.
`[WireName("OAUTH2")]` states it.

A parity test asserts all 31 against the labels read out of the pre-rewrite
database, so a C# rename is a build failure rather than a silent API change.

### Why text and not native PostgreSQL enums

A native enum is smaller and validates at the database. It was rejected because all
32 would have to be registered on the data source, created by migrations, and —
decisively — **adding a member to a PostgreSQL enum cannot run inside a
transaction**. Storing the name costs a few bytes per row, makes columns readable in
plain SQL, and matches the JSON contract exactly.

---

## Timestamps

Every instant is `timestamptz`, mapped to `DateTimeOffset`.

The previous schema used `timestamp(3) without time zone` holding UTC values — a
naive column with an implicit timezone, which is a latent bug waiting for the first
reader that assumes local time. The rewrite fixed it; the migration was agreed
before it was written, since it rewrites every table.

Timestamps are stamped by an interceptor from the application's injected clock, not
the database's, so they are comparable with the session expiry and decay logic that
reads the same clock.

---

## Naming

Tables and columns are `snake_case`, applied by one call to
`UseSnakeCaseNamingConvention()`. No entity carries a `HasColumnName`.

Two CLR types are named differently from their tables, for a reason that is purely
about C#:

| Table | CLR type | Why |
|---|---|---|
| `tasks` | `TaskItem` | `Task` collides with `System.Threading.Tasks.Task` |
| `files` | `FileAsset` | `File` collides with `System.IO.File` |

Implicit usings bring both into every file. The wire format serialises member names,
not type names, so neither rename is visible to a client.

---

## Vectors

```sql
embeddings.vector  vector(768)
```

Indexed with **HNSW over cosine distance**:

```csharp
builder.HasIndex(e => e.Vector).HasMethod("hnsw").HasOperators("vector_cosine_ops");
```

HNSW rather than IVFFlat because it needs no training pass and stays accurate as
rows are added one at a time — which is how embeddings arrive here, a document at a
time rather than in a bulk load.

The dimension is a domain constant (`RetrievalDefaults.EmbeddingDimensions`), not
configuration, because changing it invalidates every stored vector rather than
merely altering behaviour. The aggregate checks the width at construction: pgvector
rejects a wrong-width vector with an opaque error at insert time, by which point the
embedding has already been paid for.

### The embeddings table looks redundant and is not

It carries both a polymorphic discriminator (`owner_type`, `owner_id`) **and** four
nullable typed foreign keys (`note_id`, `file_id`, `memory_id`, `document_id`).

Both are needed. The discriminator lets one query search notes, files, memories and
documents together. The typed keys carry the cascade delete — a polymorphic
`owner_id` cannot have a foreign-key constraint, so without them deleting a note
would leave its embeddings behind to be retrieved forever. Exactly one typed key is
ever set, and the aggregate's factory guarantees it matches the discriminator.

---

## Indexes

50 unique and 12 descending indexes. Three patterns are worth naming:

**Descending where reads are newest-first.** Mission events, agent turns, chats,
sessions. The index is built in the direction it is read.

**Composite keyed by what the query filters on, then orders by.** Mission metric
samples are `(mission_id, key, captured_at DESC)` because a sparkline reads a window
*per gauge* — not the last N overall, which would let a frequently-sampled gauge
crowd out a rare one.

**Filtered uniques where the constraint is conditional:**

```sql
CREATE UNIQUE INDEX ix_mcp_servers_one_default_per_user
  ON mcp_servers (user_id) WHERE is_default;

CREATE UNIQUE INDEX ix_tool_executions_user_id_idempotency_key
  ON tool_executions (user_id, idempotency_key) WHERE idempotency_key IS NOT NULL;
```

"At most one default per user" is enforced by the database rather than by a handler
hoping to.

---

## Value objects

Three, each earning its place:

- **`Email`** — validated and normalised in `Create`, the only way to obtain one. An
  address cannot reach the database in a form that would make `WHERE email = @p` miss
  a row that exists. This replaces a `citext` column: the rule is testable without a
  database and the schema needs no extension.
- **`TurnLatency`** — the seven per-turn latency figures, mapped as a complex type so
  the columns are unchanged and telemetry queries still work.
- **`TurnUsage`** — tokens and cost. Cost is `decimal`, mapped `numeric(10,6)`,
  because a turn costs a fraction of a cent and these are summed over thousands of
  turns; binary floating point would accumulate visible error in a figure the user
  is billed against.

---

## Migrations

```bash
cd MindOs.Service
dotnet ef migrations add <Name> \
  --project src/MindOs.Service.Infrastructure \
  --startup-project src/MindOs.Service.Infrastructure \
  --output-dir Persistence/Migrations
```

A design-time factory builds the context without starting the web host, so a schema
change needs no Redis, OAuth credentials or signing key. The connection comes from
`MINDOS_DESIGN_CONNECTION` when set, else a local default.

Generated migrations are excluded from the style analysers via a scoped
`.editorconfig` section — `dotnet ef` rewrites them, so hand-formatting would be
undone. Everything hand-written stays fully enforced.
