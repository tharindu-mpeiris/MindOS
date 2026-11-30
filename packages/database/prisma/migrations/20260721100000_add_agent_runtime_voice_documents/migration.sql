-- ─────────────────────────────────────────────────────────────────────────────
-- Agent runtime, voice sessions, documents.
--
-- ADDITIVE ONLY. Nothing is dropped or renamed, so this migration is safe to
-- apply while the previous release is still serving traffic. `agent_runs` is
-- deliberately left in place; it is dropped in a separate, later release once
-- the new turn tables have been verified.
--
-- Two constraints below can fail on dirty data. Check before applying to a
-- populated database:
--   SELECT "userId", name, count(*) FROM agents
--    GROUP BY 1,2 HAVING count(*) > 1;              -- agents_userId_name_key
-- ─────────────────────────────────────────────────────────────────────────────

-- CreateEnum
CREATE TYPE "DocumentSource" AS ENUM ('UPLOAD', 'NOTE', 'SYNC', 'API');

-- CreateEnum
CREATE TYPE "AgentKind" AS ENUM ('ASSISTANT', 'TRIAGE', 'SPECIALIST');

-- CreateEnum
CREATE TYPE "SessionModality" AS ENUM ('TEXT', 'VOICE');

-- CreateEnum
CREATE TYPE "AgentSessionStatus" AS ENUM ('ACTIVE', 'ENDED', 'HANDED_OFF', 'FAILED');

-- CreateEnum
CREATE TYPE "TurnInputSource" AS ENUM ('TEXT', 'VOICE', 'SYSTEM');

-- CreateEnum
CREATE TYPE "TurnStatus" AS ENUM ('RUNNING', 'COMPLETED', 'INTERRUPTED', 'FAILED', 'TIMED_OUT', 'HANDED_OFF');

-- CreateEnum
CREATE TYPE "ToolSource" AS ENUM ('BUILTIN', 'MCP', 'HTTP');

-- CreateEnum
CREATE TYPE "SideEffectClass" AS ENUM ('READ', 'WRITE', 'EXTERNAL');

-- CreateEnum
CREATE TYPE "VoiceSessionStatus" AS ENUM ('PROVISIONING', 'CONNECTING', 'ACTIVE', 'RECONNECTING', 'ENDED', 'FAILED');

-- CreateEnum
CREATE TYPE "CredentialKind" AS ENUM ('API_KEY', 'BEARER', 'BASIC', 'OAUTH2');

-- CreateEnum
CREATE TYPE "AuditActor" AS ENUM ('USER', 'AGENT', 'SYSTEM');

-- AlterEnum
ALTER TYPE "EmbeddingOwner" ADD VALUE 'DOCUMENT';

-- AlterEnum
ALTER TYPE "FileKind" ADD VALUE 'TEXT';

-- DropIndex
DROP INDEX "agents_userId_idx";

-- DropIndex
DROP INDEX "chats_userId_idx";

-- DropIndex
DROP INDEX "embeddings_userId_idx";

-- DropIndex
DROP INDEX "files_userId_idx";

-- DropIndex
DROP INDEX "memories_userId_idx";

-- AlterTable
ALTER TABLE "agents" ADD COLUMN     "handoffTargets" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "kind" "AgentKind" NOT NULL DEFAULT 'ASSISTANT',
ADD COLUMN     "maxIterations" INTEGER NOT NULL DEFAULT 8,
ADD COLUMN     "promptId" TEXT NOT NULL DEFAULT 'voice-assistant',
ADD COLUMN     "promptVersion" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "temperature" DOUBLE PRECISION NOT NULL DEFAULT 0.6,
ADD COLUMN     "voiceConfig" JSONB NOT NULL DEFAULT '{}',
ALTER COLUMN "model" SET DEFAULT 'gpt-5.5';

-- AlterTable
ALTER TABLE "chats" ALTER COLUMN "model" SET DEFAULT 'gpt-5.5';

-- AlterTable
ALTER TABLE "embeddings" ADD COLUMN     "documentId" TEXT,
ADD COLUMN     "tokenCount" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "files" ADD COLUMN     "checksum" TEXT;

-- AlterTable
ALTER TABLE "memories" ADD COLUMN     "accessCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "confidence" DOUBLE PRECISION NOT NULL DEFAULT 0.8,
ADD COLUMN     "decayScore" DOUBLE PRECISION NOT NULL DEFAULT 1.0,
ADD COLUMN     "sourceTurnId" TEXT,
ADD COLUMN     "supersededById" TEXT;

-- AlterTable
ALTER TABLE "messages" ADD COLUMN     "turnId" TEXT;

-- CreateTable
CREATE TABLE "documents" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "fileId" TEXT,
    "title" TEXT NOT NULL,
    "source" "DocumentSource" NOT NULL DEFAULT 'UPLOAD',
    "sourceUri" TEXT,
    "content" TEXT NOT NULL,
    "contentHash" TEXT NOT NULL,
    "chunkCount" INTEGER NOT NULL DEFAULT 0,
    "status" "IngestStatus" NOT NULL DEFAULT 'PENDING',
    "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "agent_sessions" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "agentId" TEXT NOT NULL,
    "chatId" TEXT,
    "modality" "SessionModality" NOT NULL DEFAULT 'TEXT',
    "status" "AgentSessionStatus" NOT NULL DEFAULT 'ACTIVE',
    "turnCount" INTEGER NOT NULL DEFAULT 0,
    "totalTokens" INTEGER NOT NULL DEFAULT 0,
    "totalCostUsd" DECIMAL(10,6) NOT NULL DEFAULT 0,
    "summary" TEXT,
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastTurnAt" TIMESTAMP(3),
    "endedAt" TIMESTAMP(3),

    CONSTRAINT "agent_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "agent_turns" (
    "id" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "agentId" TEXT NOT NULL,
    "index" INTEGER NOT NULL,
    "input" TEXT NOT NULL,
    "inputSource" "TurnInputSource" NOT NULL DEFAULT 'TEXT',
    "response" TEXT,
    "fullResponse" TEXT,
    "status" "TurnStatus" NOT NULL DEFAULT 'RUNNING',
    "state" TEXT NOT NULL DEFAULT 'CONTEXT_BUILD',
    "error" TEXT,
    "errorClass" TEXT,
    "ttftMs" INTEGER,
    "firstAudioMs" INTEGER,
    "totalMs" INTEGER,
    "contextMs" INTEGER,
    "sttMs" INTEGER,
    "ttsTtfbMs" INTEGER,
    "interruptedAtMs" INTEGER,
    "promptId" TEXT,
    "promptVersion" INTEGER,
    "model" TEXT,
    "inputTokens" INTEGER NOT NULL DEFAULT 0,
    "outputTokens" INTEGER NOT NULL DEFAULT 0,
    "cachedTokens" INTEGER NOT NULL DEFAULT 0,
    "costUsd" DECIMAL(10,6) NOT NULL DEFAULT 0,
    "retrievedMemoryIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "retrievedChunkIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "contextPrefetchHit" BOOLEAN NOT NULL DEFAULT false,
    "handoffToAgentId" TEXT,
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endedAt" TIMESTAMP(3),

    CONSTRAINT "agent_turns_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tool_executions" (
    "id" TEXT NOT NULL,
    "turnId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "toolName" TEXT NOT NULL,
    "toolSource" "ToolSource" NOT NULL,
    "sideEffect" "SideEffectClass" NOT NULL,
    "arguments" JSONB NOT NULL,
    "result" JSONB,
    "ok" BOOLEAN NOT NULL DEFAULT false,
    "errorClass" TEXT,
    "errorMsg" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 1,
    "durationMs" INTEGER,
    "timedOut" BOOLEAN NOT NULL DEFAULT false,
    "idempotencyKey" TEXT,
    "confirmationRequired" BOOLEAN NOT NULL DEFAULT false,
    "confirmedByUser" BOOLEAN NOT NULL DEFAULT false,
    "mcpServerId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tool_executions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "voice_sessions" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "agentSessionId" TEXT NOT NULL,
    "roomName" TEXT NOT NULL,
    "status" "VoiceSessionStatus" NOT NULL DEFAULT 'PROVISIONING',
    "locale" TEXT NOT NULL DEFAULT 'en-US',
    "sttProvider" TEXT,
    "ttsProvider" TEXT,
    "failovers" INTEGER NOT NULL DEFAULT 0,
    "turnCount" INTEGER NOT NULL DEFAULT 0,
    "interruptionCount" INTEGER NOT NULL DEFAULT 0,
    "avgFirstAudioMs" INTEGER,
    "recordingEnabled" BOOLEAN NOT NULL DEFAULT false,
    "recordingKey" TEXT,
    "recordingExpiresAt" TIMESTAMP(3),
    "endReason" TEXT,
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "connectedAt" TIMESTAMP(3),
    "endedAt" TIMESTAMP(3),

    CONSTRAINT "voice_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "credentials" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" "CredentialKind" NOT NULL,
    "ciphertext" BYTEA NOT NULL,
    "keyId" TEXT NOT NULL,
    "scopes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "expiresAt" TIMESTAMP(3),
    "lastUsedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "credentials_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "actor" "AuditActor" NOT NULL DEFAULT 'USER',
    "action" TEXT NOT NULL,
    "resource" TEXT NOT NULL,
    "turnId" TEXT,
    "before" JSONB,
    "after" JSONB,
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "turn_metrics" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "bucket" TIMESTAMP(3) NOT NULL,
    "modality" "SessionModality" NOT NULL,
    "turnCount" INTEGER NOT NULL DEFAULT 0,
    "interruptions" INTEGER NOT NULL DEFAULT 0,
    "failures" INTEGER NOT NULL DEFAULT 0,
    "p50FirstAudioMs" INTEGER,
    "p95FirstAudioMs" INTEGER,
    "p50TtftMs" INTEGER,
    "p95TtftMs" INTEGER,
    "totalTokens" INTEGER NOT NULL DEFAULT 0,
    "totalCostUsd" DECIMAL(10,6) NOT NULL DEFAULT 0,

    CONSTRAINT "turn_metrics_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "documents_userId_status_idx" ON "documents"("userId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "documents_userId_contentHash_key" ON "documents"("userId", "contentHash");

-- CreateIndex
CREATE INDEX "agent_sessions_userId_startedAt_idx" ON "agent_sessions"("userId", "startedAt" DESC);

-- CreateIndex
CREATE INDEX "agent_sessions_userId_status_idx" ON "agent_sessions"("userId", "status");

-- CreateIndex
CREATE INDEX "agent_sessions_agentId_idx" ON "agent_sessions"("agentId");

-- CreateIndex
CREATE INDEX "agent_turns_userId_startedAt_idx" ON "agent_turns"("userId", "startedAt" DESC);

-- CreateIndex
CREATE INDEX "agent_turns_status_startedAt_idx" ON "agent_turns"("status", "startedAt");

-- CreateIndex
CREATE UNIQUE INDEX "agent_turns_sessionId_index_key" ON "agent_turns"("sessionId", "index");

-- CreateIndex
CREATE INDEX "tool_executions_turnId_idx" ON "tool_executions"("turnId");

-- CreateIndex
CREATE INDEX "tool_executions_userId_toolName_createdAt_idx" ON "tool_executions"("userId", "toolName", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "tool_executions_toolName_ok_createdAt_idx" ON "tool_executions"("toolName", "ok", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "tool_executions_idempotencyKey_key" ON "tool_executions"("idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "voice_sessions_agentSessionId_key" ON "voice_sessions"("agentSessionId");

-- CreateIndex
CREATE UNIQUE INDEX "voice_sessions_roomName_key" ON "voice_sessions"("roomName");

-- CreateIndex
CREATE INDEX "voice_sessions_userId_startedAt_idx" ON "voice_sessions"("userId", "startedAt" DESC);

-- CreateIndex
CREATE INDEX "voice_sessions_status_idx" ON "voice_sessions"("status");

-- CreateIndex
CREATE UNIQUE INDEX "credentials_userId_name_key" ON "credentials"("userId", "name");

-- CreateIndex
CREATE INDEX "audit_logs_userId_createdAt_idx" ON "audit_logs"("userId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "audit_logs_resource_idx" ON "audit_logs"("resource");

-- CreateIndex
CREATE INDEX "audit_logs_turnId_idx" ON "audit_logs"("turnId");

-- CreateIndex
CREATE INDEX "turn_metrics_bucket_idx" ON "turn_metrics"("bucket");

-- CreateIndex
CREATE UNIQUE INDEX "turn_metrics_userId_bucket_modality_key" ON "turn_metrics"("userId", "bucket", "modality");

-- CreateIndex
CREATE INDEX "agents_userId_isActive_idx" ON "agents"("userId", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "agents_userId_name_key" ON "agents"("userId", "name");

-- CreateIndex
CREATE INDEX "chats_userId_updatedAt_idx" ON "chats"("userId", "updatedAt" DESC);

-- CreateIndex
CREATE INDEX "embeddings_userId_ownerType_idx" ON "embeddings"("userId", "ownerType");

-- CreateIndex
CREATE INDEX "files_userId_checksum_idx" ON "files"("userId", "checksum");

-- CreateIndex
CREATE UNIQUE INDEX "memories_supersededById_key" ON "memories"("supersededById");

-- CreateIndex
CREATE INDEX "memories_userId_decayScore_idx" ON "memories"("userId", "decayScore" DESC);

-- CreateIndex
CREATE INDEX "memories_sourceTurnId_idx" ON "memories"("sourceTurnId");

-- CreateIndex
CREATE INDEX "messages_turnId_idx" ON "messages"("turnId");

-- AddForeignKey
ALTER TABLE "documents" ADD CONSTRAINT "documents_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "documents" ADD CONSTRAINT "documents_fileId_fkey" FOREIGN KEY ("fileId") REFERENCES "files"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "memories" ADD CONSTRAINT "memories_supersededById_fkey" FOREIGN KEY ("supersededById") REFERENCES "memories"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agent_sessions" ADD CONSTRAINT "agent_sessions_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agent_sessions" ADD CONSTRAINT "agent_sessions_agentId_fkey" FOREIGN KEY ("agentId") REFERENCES "agents"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agent_sessions" ADD CONSTRAINT "agent_sessions_chatId_fkey" FOREIGN KEY ("chatId") REFERENCES "chats"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agent_turns" ADD CONSTRAINT "agent_turns_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "agent_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agent_turns" ADD CONSTRAINT "agent_turns_agentId_fkey" FOREIGN KEY ("agentId") REFERENCES "agents"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tool_executions" ADD CONSTRAINT "tool_executions_turnId_fkey" FOREIGN KEY ("turnId") REFERENCES "agent_turns"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "voice_sessions" ADD CONSTRAINT "voice_sessions_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "voice_sessions" ADD CONSTRAINT "voice_sessions_agentSessionId_fkey" FOREIGN KEY ("agentSessionId") REFERENCES "agent_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "embeddings" ADD CONSTRAINT "embeddings_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "documents"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "credentials" ADD CONSTRAINT "credentials_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ─────────────────────────────────────────────────────────────────────────────
-- Constraints and indexes Prisma cannot express.
-- ─────────────────────────────────────────────────────────────────────────────

-- Exactly one active voice session per user. Previously this kind of rule was
-- enforced in the service layer, which is racy under concurrent requests — two
-- simultaneous "start call" clicks could both win.
CREATE UNIQUE INDEX IF NOT EXISTS "voice_sessions_one_active"
  ON "voice_sessions" ("userId")
  WHERE "status" IN ('PROVISIONING', 'CONNECTING', 'ACTIVE', 'RECONNECTING');

-- Exactly one default MCP server per user. The schema comment on McpServer
-- notes this was application-enforced because "Prisma cannot express a partial
-- unique index" — true, but raw SQL can, and it closes the race for free.
CREATE UNIQUE INDEX IF NOT EXISTS "mcp_servers_one_default"
  ON "mcp_servers" ("userId")
  WHERE "isDefault";

-- Lexical half of hybrid retrieval (vector KNN + trigram, fused with RRF).
CREATE INDEX IF NOT EXISTS "embeddings_content_trgm"
  ON "embeddings" USING gin ("content" gin_trgm_ops);

-- Turn analytics. The common operational query is "recent slow turns", and a
-- partial index keeps it cheap as agent_turns grows.
CREATE INDEX IF NOT EXISTS "agent_turns_slow"
  ON "agent_turns" ("startedAt" DESC)
  WHERE "totalMs" > 3000;

