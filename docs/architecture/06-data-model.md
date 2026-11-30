# 06 — Data Model

PostgreSQL 16 + pgvector, managed by Prisma. This extends the existing schema
rather than replacing it; every current model is preserved.

## What changes

| Model | Change |
|---|---|
| `User` | Unchanged. Single local user; relations added for new models. |
| `Session`, `Account`, `Verification` | **Keep, still unused.** Auth stays disabled. Dropping them would only have to be undone later. |
| `Agent` | Extended: `kind`, `promptId`, `promptVersion`, `voiceConfig`, `handoffTargets` |
| `AgentRun` | **Superseded by `AgentSession` + `AgentTurn`.** `steps: Json` cannot be queried or aggregated. Migrated, then dropped. |
| `Memory` | Extended: `decayScore`, `accessCount`, `supersededById`, `confidence` |
| `Embedding` | Extended with a `document` owner and a composite index for filtered ANN |
| — | **New:** `VoiceSession`, `AgentSession`, `AgentTurn`, `ToolExecution`, `Document`, `AuditLog`, `Credential`, `TurnMetric` |

### Why `AgentRun.steps: Json` has to go

It cannot answer the questions that matter operationally: p95 latency of the
`search_knowledge` tool, which tools fail most, how many turns were interrupted,
what a turn cost. Relational `AgentTurn` + `ToolExecution` rows make all of these
plain SQL. This is the single most valuable schema change in the document.

## Tenancy note

Every user-owned row carries `userId` and every repository filters on it. In
single-user mode this is always the same value — the discipline is what makes a
future tenancy migration a schema change (add `organizationId`, backfill,
re-index) instead of an audit of every query in the codebase. Do not drop it.

## Schema

```prisma
// ─────────────────────────────────────────────────────────────────────────────
// MindOS — data model
// PostgreSQL 16 + pgvector. Single-user mode: auth disabled, userId retained
// as the row-scoping seam.
// ─────────────────────────────────────────────────────────────────────────────

generator client {
  provider        = "prisma-client-js"
  output          = "../generated/client"
  previewFeatures = ["postgresqlExtensions"]
}

datasource db {
  provider   = "postgresql"
  url        = env("DATABASE_URL")
  extensions = [vector, pg_trgm, uuidOssp(map: "uuid-ossp")]
}

// ── Identity ─────────────────────────────────────────────────────────────────
// Auth is disabled; one local user is provisioned at boot (auth/local-user.ts).
// Session/Account/Verification are retained for a future auth enablement.

model User {
  id            String   @id @default(uuid())
  email         String   @unique
  name          String?
  emailVerified Boolean  @default(false)
  image         String?
  role          UserRole @default(USER)
  createdAt     DateTime @default(now())
  updatedAt     DateTime @updatedAt

  sessions       Session[]
  accounts       Account[]
  notes          Note[]
  files          FileAsset[]
  documents      Document[]
  chats          Chat[]
  messages       Message[]
  memories       Memory[]
  tasks          Task[]
  events         CalendarEvent[]
  nodes          GraphNode[]
  edges          GraphEdge[]
  agents         Agent[]
  agentSessions  AgentSession[]
  voiceSessions  VoiceSession[]
  mcpServers     McpServer[]
  credentials    Credential[]
  auditLogs      AuditLog[]
  settings       UserSettings?

  @@map("users")
}

enum UserRole {
  USER
  ADMIN
}

model Session {
  id        String   @id @default(uuid())
  userId    String
  token     String   @unique
  expiresAt DateTime
  ipAddress String?
  userAgent String?
  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt

  user User @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@index([userId])
  @@map("sessions")
}

model Account {
  id                    String    @id @default(uuid())
  userId                String
  accountId             String
  providerId            String
  accessToken           String?
  refreshToken          String?
  accessTokenExpiresAt  DateTime?
  refreshTokenExpiresAt DateTime?
  scope                 String?
  idToken               String?
  password              String?
  createdAt             DateTime  @default(now())
  updatedAt             DateTime  @updatedAt

  user User @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@unique([providerId, accountId])
  @@index([userId])
  @@map("accounts")
}

model Verification {
  id         String   @id @default(uuid())
  identifier String
  value      String
  expiresAt  DateTime
  createdAt  DateTime @default(now())
  updatedAt  DateTime @updatedAt

  @@index([identifier])
  @@map("verifications")
}

model UserSettings {
  id           String   @id @default(uuid())
  userId       String   @unique
  theme        String   @default("system")
  locale       String   @default("en")
  chatModel    String   @default("gemini-2.5-flash")
  voiceEnabled Boolean  @default(true)
  preferences  Json     @default("{}")
  createdAt    DateTime @default(now())
  updatedAt    DateTime @updatedAt

  user User @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@map("user_settings")
}

// ── Agents ───────────────────────────────────────────────────────────────────

model Agent {
  id             String    @id @default(uuid())
  userId         String
  name           String
  description    String?
  kind           AgentKind @default(ASSISTANT)

  // Prompt is a versioned registry reference, not an inline string — enables
  // rollback without deploy and attribution of quality regressions.
  promptId       String    @default("voice-assistant")
  promptVersion  Int       @default(1)
  systemPrompt   String    @default("") // override; empty = use registry

  model          String    @default("gemini-2.5-flash")
  temperature    Float     @default(0.6)
  maxIterations  Int       @default(8)

  tools          String[]  @default([]) // allowlist; empty = all available
  handoffTargets String[]  @default([]) // agent ids this one may hand off to

  voiceConfig    Json      @default("{}") // { ttsVoice, sttLocale, strategy }
  config         Json      @default("{}")
  isActive       Boolean   @default(true)

  createdAt      DateTime  @default(now())
  updatedAt      DateTime  @updatedAt

  user     User           @relation(fields: [userId], references: [id], onDelete: Cascade)
  sessions AgentSession[]
  turns    AgentTurn[]

  @@unique([userId, name])
  @@index([userId, isActive])
  @@map("agents")
}

enum AgentKind {
  ASSISTANT   // general-purpose
  TRIAGE      // routes to specialists
  SPECIALIST  // narrow domain + tools
}

// ── Conversation sessions ────────────────────────────────────────────────────
// One aggregate spanning text and voice. A voice call has both an AgentSession
// (semantics) and a VoiceSession (media).

model AgentSession {
  id           String             @id @default(uuid())
  userId       String
  agentId      String
  chatId       String?            // set when the session is text-backed
  modality     SessionModality    @default(TEXT)
  status       AgentSessionStatus @default(ACTIVE)

  turnCount    Int                @default(0)
  totalTokens  Int                @default(0)
  totalCostUsd Decimal            @default(0) @db.Decimal(10, 6)

  summary      String?            // rolling short-term memory, worker-maintained
  metadata     Json               @default("{}")

  startedAt    DateTime           @default(now())
  lastTurnAt   DateTime?
  endedAt      DateTime?

  user         User          @relation(fields: [userId], references: [id], onDelete: Cascade)
  agent        Agent         @relation(fields: [agentId], references: [id])
  chat         Chat?         @relation(fields: [chatId], references: [id], onDelete: SetNull)
  turns        AgentTurn[]
  voiceSession VoiceSession?

  @@index([userId, startedAt(sort: Desc)])
  @@index([userId, status])
  @@index([agentId])
  @@map("agent_sessions")
}

enum SessionModality {
  TEXT
  VOICE
}

enum AgentSessionStatus {
  ACTIVE
  ENDED
  HANDED_OFF
  FAILED
}

// ── Turns ────────────────────────────────────────────────────────────────────
// The unit of work. One row per user utterance. Replaces AgentRun.steps.

model AgentTurn {
  id        String     @id @default(uuid())
  sessionId String
  userId    String
  agentId   String
  index     Int        // ordinal within the session

  input        String
  inputSource  TurnInputSource @default(TEXT)
  response     String?         // what the user actually received (truncated if interrupted)
  fullResponse String?         // complete generation; analytics only, never re-fed to the model

  status        TurnStatus @default(RUNNING)
  state         String     @default("CONTEXT_BUILD") // last state machine state
  error         String?
  errorClass    String?

  // Latency breakdown — the reason this table exists.
  ttftMs        Int?
  firstAudioMs  Int?
  totalMs       Int?
  contextMs     Int?
  sttMs         Int?
  ttsTtfbMs     Int?

  interruptedAtMs Int?

  promptId      String?
  promptVersion Int?
  model         String?
  inputTokens   Int      @default(0)
  outputTokens  Int      @default(0)
  cachedTokens  Int      @default(0)
  costUsd       Decimal  @default(0) @db.Decimal(10, 6)

  // Retrieval provenance — supports citations and retrieval-quality analysis.
  retrievedMemoryIds String[] @default([])
  retrievedChunkIds  String[] @default([])
  contextPrefetchHit Boolean  @default(false)

  handoffToAgentId String?
  metadata         Json     @default("{}")

  startedAt DateTime  @default(now())
  endedAt   DateTime?

  session    AgentSession    @relation(fields: [sessionId], references: [id], onDelete: Cascade)
  agent      Agent           @relation(fields: [agentId], references: [id])
  executions ToolExecution[]

  @@unique([sessionId, index])
  @@index([userId, startedAt(sort: Desc)])
  @@index([sessionId, index])
  @@index([status, startedAt])
  @@map("agent_turns")
}

enum TurnInputSource {
  TEXT
  VOICE
  SYSTEM
}

enum TurnStatus {
  RUNNING
  COMPLETED
  INTERRUPTED
  FAILED
  TIMED_OUT
  HANDED_OFF
}

// ── Tool executions ──────────────────────────────────────────────────────────

model ToolExecution {
  id     String @id @default(uuid())
  turnId String
  userId String

  toolName   String
  toolSource ToolSource
  sideEffect SideEffectClass

  arguments Json
  result    Json?
  ok        Boolean @default(false)

  errorClass String?
  errorMsg   String?

  attempts   Int  @default(1)
  durationMs Int?
  timedOut   Boolean @default(false)

  // Set for idempotent tools; a unique index makes replay safe.
  idempotencyKey String?

  confirmationRequired Boolean @default(false)
  confirmedByUser      Boolean @default(false)

  mcpServerId String?
  createdAt   DateTime @default(now())

  turn AgentTurn @relation(fields: [turnId], references: [id], onDelete: Cascade)

  @@unique([idempotencyKey])
  @@index([turnId])
  @@index([userId, toolName, createdAt(sort: Desc)])
  @@index([toolName, ok, createdAt])
  @@map("tool_executions")
}

enum ToolSource {
  BUILTIN
  MCP
  HTTP
}

enum SideEffectClass {
  READ
  WRITE
  EXTERNAL
}

// ── Voice sessions ───────────────────────────────────────────────────────────

model VoiceSession {
  id             String  @id @default(uuid())
  userId         String
  agentSessionId String  @unique

  roomName    String  @unique
  status      VoiceSessionStatus @default(PROVISIONING)
  locale      String  @default("en-US")

  sttProvider String?
  ttsProvider String?
  failovers   Int     @default(0)

  // Quality signals.
  turnCount        Int   @default(0)
  interruptionCount Int  @default(0)
  avgFirstAudioMs  Int?

  recordingEnabled Boolean @default(false)
  recordingKey     String? // S3 key; null unless explicitly opted in
  recordingExpiresAt DateTime?

  endReason String?  // user_ended | idle_timeout | max_duration | transport_lost | error
  metadata  Json     @default("{}")

  startedAt   DateTime  @default(now())
  connectedAt DateTime?
  endedAt     DateTime?

  user         User         @relation(fields: [userId], references: [id], onDelete: Cascade)
  agentSession AgentSession @relation(fields: [agentSessionId], references: [id], onDelete: Cascade)

  @@index([userId, startedAt(sort: Desc)])
  @@index([status])
  @@map("voice_sessions")
}

enum VoiceSessionStatus {
  PROVISIONING
  CONNECTING
  ACTIVE
  RECONNECTING
  ENDED
  FAILED
}

// ── Chat (existing) ──────────────────────────────────────────────────────────

model Chat {
  id        String   @id @default(uuid())
  userId    String
  title     String   @default("New chat")
  model     String   @default("gemini-2.5-flash")
  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt

  user     User           @relation(fields: [userId], references: [id], onDelete: Cascade)
  messages Message[]
  sessions AgentSession[]

  @@index([userId, updatedAt(sort: Desc)])
  @@map("chats")
}

model Message {
  id        String      @id @default(uuid())
  chatId    String
  userId    String
  turnId    String?     // links a message to its turn trace
  role      MessageRole
  content   String
  metadata  Json        @default("{}")
  createdAt DateTime    @default(now())

  chat Chat @relation(fields: [chatId], references: [id], onDelete: Cascade)
  user User @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@index([chatId, createdAt])
  @@index([turnId])
  @@map("messages")
}

enum MessageRole {
  SYSTEM
  USER
  ASSISTANT
  TOOL
}

// ── Memory ───────────────────────────────────────────────────────────────────

model Memory {
  id         String     @id @default(uuid())
  userId     String
  content    String
  kind       MemoryKind @default(SEMANTIC)

  importance Float      @default(0.5)  // 0..1, set at extraction
  confidence Float      @default(0.8)  // extraction confidence
  decayScore Float      @default(1.0)  // recomputed nightly by the worker
  accessCount Int       @default(0)

  source     String?    // turn:<id> | note:<id> | manual
  sourceTurnId String?

  // Corrections supersede rather than duplicate.
  supersededById String? @unique
  supersededBy   Memory? @relation("MemorySupersede", fields: [supersededById], references: [id])
  supersedes     Memory? @relation("MemorySupersede")

  metadata   Json     @default("{}")
  lastUsedAt DateTime?
  createdAt  DateTime @default(now())
  updatedAt  DateTime @updatedAt

  user       User        @relation(fields: [userId], references: [id], onDelete: Cascade)
  embeddings Embedding[]

  @@index([userId, kind])
  @@index([userId, decayScore(sort: Desc)])
  @@index([sourceTurnId])
  @@map("memories")
}

enum MemoryKind {
  SEMANTIC
  EPISODIC
  PROCEDURAL
}

// ── Knowledge: notes, files, documents ───────────────────────────────────────

model Note {
  id         String   @id @default(uuid())
  userId     String
  title      String
  content    String   @default("")
  tags       String[] @default([])
  isPinned   Boolean  @default(false)
  isArchived Boolean  @default(false)
  createdAt  DateTime @default(now())
  updatedAt  DateTime @updatedAt

  user       User        @relation(fields: [userId], references: [id], onDelete: Cascade)
  embeddings Embedding[]

  @@index([userId, isArchived, updatedAt(sort: Desc)])
  @@map("notes")
}

model FileAsset {
  id            String       @id @default(uuid())
  userId        String
  filename      String
  mimeType      String
  size          Int
  storageKey    String
  checksum      String?      // sha256 — dedupes re-uploads
  kind          FileKind
  status        IngestStatus @default(PENDING)
  extractedText String?
  metadata      Json         @default("{}")
  createdAt     DateTime     @default(now())
  updatedAt     DateTime     @updatedAt

  user       User        @relation(fields: [userId], references: [id], onDelete: Cascade)
  documents  Document[]
  embeddings Embedding[]

  @@index([userId, status])
  @@index([userId, checksum])
  @@map("files")
}

enum FileKind {
  PDF
  IMAGE
  AUDIO
  TEXT
  OTHER
}

enum IngestStatus {
  PENDING
  PROCESSING
  READY
  FAILED
}

/// A retrievable knowledge unit. Separates "the uploaded artifact" (FileAsset)
/// from "the thing RAG retrieves" — one PDF may yield several documents, and a
/// document may have no file at all (a synced wiki page, an API payload).
model Document {
  id       String @id @default(uuid())
  userId   String
  fileId   String?

  title    String
  source   DocumentSource @default(UPLOAD)
  sourceUri String?
  content  String
  contentHash String        // skips re-embedding unchanged content

  chunkCount Int          @default(0)
  status     IngestStatus @default(PENDING)

  tags     String[] @default([])
  metadata Json     @default("{}")

  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt

  user       User        @relation(fields: [userId], references: [id], onDelete: Cascade)
  file       FileAsset?  @relation(fields: [fileId], references: [id], onDelete: Cascade)
  embeddings Embedding[]

  @@unique([userId, contentHash])
  @@index([userId, status])
  @@map("documents")
}

enum DocumentSource {
  UPLOAD
  NOTE
  SYNC
  API
}

// ── Embeddings (pgvector) ────────────────────────────────────────────────────

model Embedding {
  id         String         @id @default(uuid())
  userId     String
  ownerType  EmbeddingOwner
  ownerId    String
  chunkIndex Int            @default(0)
  content    String
  tokenCount Int            @default(0)
  embedding  Unsupported("vector(1536)")?
  metadata   Json           @default("{}")
  createdAt  DateTime       @default(now())

  note     Note?      @relation(fields: [noteId], references: [id], onDelete: Cascade)
  noteId   String?
  file     FileAsset? @relation(fields: [fileId], references: [id], onDelete: Cascade)
  fileId   String?
  memory   Memory?    @relation(fields: [memoryId], references: [id], onDelete: Cascade)
  memoryId String?
  document Document?  @relation(fields: [documentId], references: [id], onDelete: Cascade)
  documentId String?

  @@index([userId, ownerType])
  @@index([ownerType, ownerId])
  @@map("embeddings")
}

enum EmbeddingOwner {
  NOTE
  FILE
  MEMORY
  DOCUMENT
}

// ── MCP (existing) ───────────────────────────────────────────────────────────

model McpServer {
  id            String              @id @default(uuid())
  userId        String
  name          String
  description   String?
  transport     McpTransport        @default(STDIO)
  command       String?
  args          String[]            @default([])
  url           String?
  headers       Json                @default("{}")
  env           Json                @default("{}")
  enabled       Boolean             @default(true)
  isDefault     Boolean             @default(false)
  status        McpConnectionStatus @default(UNKNOWN)
  lastError     String?
  lastCheckedAt DateTime?
  toolCount     Int                 @default(0)
  createdAt     DateTime            @default(now())
  updatedAt     DateTime            @updatedAt

  user User @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@unique([userId, name])
  @@index([userId, enabled])
  @@map("mcp_servers")
}

enum McpTransport {
  STDIO
  SSE
  HTTP
}

enum McpConnectionStatus {
  UNKNOWN
  CONNECTING
  CONNECTED
  ERROR
  DISABLED
}

/// Outbound credentials for business-system tools (HTTP tool source).
/// Values are envelope-encrypted with a KMS data key — never plaintext.
model Credential {
  id          String         @id @default(uuid())
  userId      String
  name        String
  kind        CredentialKind
  ciphertext  Bytes          // KMS-encrypted payload
  keyId       String         // KMS key reference for rotation
  scopes      String[]       @default([])
  expiresAt   DateTime?
  lastUsedAt  DateTime?
  createdAt   DateTime       @default(now())
  updatedAt   DateTime       @updatedAt

  user User @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@unique([userId, name])
  @@map("credentials")
}

enum CredentialKind {
  API_KEY
  BEARER
  BASIC
  OAUTH2
}

// ── Tasks / calendar / graph (existing, unchanged) ───────────────────────────

model Task {
  id          String       @id @default(uuid())
  userId      String
  title       String
  description String?
  status      TaskStatus   @default(TODO)
  priority    TaskPriority @default(MEDIUM)
  dueAt       DateTime?
  completedAt DateTime?
  tags        String[]     @default([])
  createdAt   DateTime     @default(now())
  updatedAt   DateTime     @updatedAt

  user User @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@index([userId, status])
  @@index([userId, dueAt])
  @@map("tasks")
}

enum TaskStatus {
  TODO
  IN_PROGRESS
  DONE
  CANCELLED
}

enum TaskPriority {
  LOW
  MEDIUM
  HIGH
  URGENT
}

model CalendarEvent {
  id          String   @id @default(uuid())
  userId      String
  title       String
  description String?
  location    String?
  startAt     DateTime
  endAt       DateTime
  allDay      Boolean  @default(false)
  color       String?
  metadata    Json     @default("{}")
  createdAt   DateTime @default(now())
  updatedAt   DateTime @updatedAt

  user User @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@index([userId, startAt])
  @@map("calendar_events")
}

model GraphNode {
  id        String   @id @default(uuid())
  userId    String
  label     String
  type      String   @default("concept")
  data      Json     @default("{}")
  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt

  user     User        @relation(fields: [userId], references: [id], onDelete: Cascade)
  outgoing GraphEdge[] @relation("SourceNode")
  incoming GraphEdge[] @relation("TargetNode")

  @@index([userId, type])
  @@map("graph_nodes")
}

model GraphEdge {
  id        String   @id @default(uuid())
  userId    String
  sourceId  String
  targetId  String
  relation  String   @default("related_to")
  weight    Float    @default(1.0)
  createdAt DateTime @default(now())

  user   User      @relation(fields: [userId], references: [id], onDelete: Cascade)
  source GraphNode @relation("SourceNode", fields: [sourceId], references: [id], onDelete: Cascade)
  target GraphNode @relation("TargetNode", fields: [targetId], references: [id], onDelete: Cascade)

  @@unique([sourceId, targetId, relation])
  @@index([userId])
  @@map("graph_edges")
}

// ── Audit + analytics ────────────────────────────────────────────────────────

/// Append-only. Records state-changing actions, especially agent-initiated ones.
/// In single-user mode this is not a compliance control — it is the record of
/// what the agent did on the user's behalf, which is what makes autonomous
/// tool execution reviewable.
model AuditLog {
  id       String      @id @default(uuid())
  userId   String
  actor    AuditActor  @default(USER)
  action   String      // note.created | tool.executed | session.started …
  resource String      // note:<id>
  turnId   String?
  before   Json?
  after    Json?
  metadata Json        @default("{}")
  createdAt DateTime   @default(now())

  user User @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@index([userId, createdAt(sort: Desc)])
  @@index([resource])
  @@index([turnId])
  @@map("audit_logs")
}

enum AuditActor {
  USER
  AGENT
  SYSTEM
}

/// Hourly rollups written by the analytics worker. Keeps dashboards off the
/// hot turn table.
model TurnMetric {
  id     String   @id @default(uuid())
  userId String
  bucket DateTime // hour, UTC

  modality      SessionModality
  turnCount     Int   @default(0)
  interruptions Int   @default(0)
  failures      Int   @default(0)
  p50FirstAudioMs Int?
  p95FirstAudioMs Int?
  p50TtftMs     Int?
  p95TtftMs     Int?
  totalTokens   Int   @default(0)
  totalCostUsd  Decimal @default(0) @db.Decimal(10, 6)

  @@unique([userId, bucket, modality])
  @@index([bucket])
  @@map("turn_metrics")
}
```

## Indexes requiring raw SQL

Prisma cannot express these; they go in a manual migration alongside the
existing `prisma/sql/vector_index.sql`.

```sql
-- ANN index. HNSW: better recall/latency than IVFFlat, no training step,
-- higher build cost — the right trade for a read-heavy corpus.
CREATE INDEX IF NOT EXISTS embeddings_vector_hnsw
  ON embeddings USING hnsw (embedding vector_cosine_ops)
  WITH (m = 16, ef_construction = 64);

-- Filtered ANN. Retrieval is always scoped by user and usually by owner type,
-- so the filter must be indexed or Postgres over-fetches then discards.
CREATE INDEX IF NOT EXISTS embeddings_user_owner
  ON embeddings (user_id, owner_type);

-- Hybrid retrieval: lexical half of vector + trigram.
CREATE INDEX IF NOT EXISTS embeddings_content_trgm
  ON embeddings USING gin (content gin_trgm_ops);

-- Only one MCP default per user. Prisma cannot express partial uniques; today
-- this is enforced in the service layer, which is racy.
CREATE UNIQUE INDEX IF NOT EXISTS mcp_servers_one_default
  ON mcp_servers (user_id) WHERE is_default;

-- Only one active voice session per user.
CREATE UNIQUE INDEX IF NOT EXISTS voice_sessions_one_active
  ON voice_sessions (user_id)
  WHERE status IN ('PROVISIONING', 'CONNECTING', 'ACTIVE', 'RECONNECTING');

-- Turn analytics: the common query is "recent failures/slow turns".
CREATE INDEX IF NOT EXISTS agent_turns_slow
  ON agent_turns (started_at DESC) WHERE total_ms > 3000;
```

The two partial unique indexes are worth highlighting. The MCP default is
currently enforced only in application code — a documented limitation in the
existing schema comment. It is a genuine race under concurrent writes, and the
partial index closes it at essentially zero cost.

## Query patterns

**Hybrid retrieval** — vector plus lexical, reciprocal-rank fused:

```sql
WITH vec AS (
  SELECT id, content, owner_type, owner_id,
         1 - (embedding <=> $1::vector) AS score,
         ROW_NUMBER() OVER (ORDER BY embedding <=> $1::vector) AS rank
  FROM embeddings
  WHERE user_id = $2 AND embedding IS NOT NULL
  ORDER BY embedding <=> $1::vector
  LIMIT 40
),
lex AS (
  SELECT id, content, owner_type, owner_id,
         similarity(content, $3) AS score,
         ROW_NUMBER() OVER (ORDER BY similarity(content, $3) DESC) AS rank
  FROM embeddings
  WHERE user_id = $2 AND content % $3
  LIMIT 40
)
SELECT COALESCE(v.id, l.id) AS id,
       COALESCE(v.content, l.content) AS content,
       COALESCE(1.0 / (60 + v.rank), 0) + COALESCE(1.0 / (60 + l.rank), 0) AS rrf
FROM vec v FULL OUTER JOIN lex l USING (id)
ORDER BY rrf DESC
LIMIT 8;
```

RRF avoids having to normalize a cosine distance against a trigram similarity —
they are not on comparable scales, and rank fusion sidesteps the problem
entirely.

**Tool reliability** — the query `AgentRun.steps` could never answer:

```sql
SELECT tool_name,
       count(*)                                   AS calls,
       avg(duration_ms)::int                      AS avg_ms,
       percentile_cont(0.95) WITHIN GROUP (ORDER BY duration_ms)::int AS p95_ms,
       round(100.0 * count(*) FILTER (WHERE NOT ok) / count(*), 2)    AS error_pct
FROM tool_executions
WHERE created_at > now() - interval '24 hours'
GROUP BY tool_name
ORDER BY error_pct DESC, calls DESC;
```

## Retention

| Data | Retention | Mechanism |
|---|---|---|
| `agent_turns` | 90 days full, then trim `fullResponse` | Nightly worker |
| `tool_executions` | 90 days | Cascade with turn |
| `audit_logs` | 1 year | Nightly worker |
| `voice_sessions` recordings | 30 days (configurable) | S3 lifecycle + worker |
| `turn_metrics` | Indefinite | Small; the long-term record |
| `memories` | Indefinite; decayed | Nightly decay job |
| Redis session state | 1h past last activity | TTL |

`agent_turns` is the fastest-growing table. `fullResponse` is only needed for
interrupt analysis, so trimming it at 90 days while keeping the row preserves
metrics at a fraction of the storage.

## Migration sequence

Additive first, destructive last, with a verification gate between:

1. **Additive** — new models, new columns with defaults, new indexes
   (`CREATE INDEX CONCURRENTLY` for anything on a populated table). Zero
   downtime; old code keeps working.
2. **Backfill** — worker migrates `AgentRun` rows into `AgentSession` +
   `AgentTurn`. Idempotent, resumable, no lock held.
3. **Dual-write** — the new runtime writes turns; `AgentRun` writes continue
   behind a flag until the new path is verified.
4. **Cutover** — reads move to `AgentTurn`. Flag off.
5. **Destructive** — drop `AgentRun` only after a full retention window has
   passed with no reads. Separate migration, separate release.

Step 5 in its own release is deliberate. A dropped table cannot be rolled back
by redeploying.
