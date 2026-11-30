-- Mission Control.
--
-- Purely additive: new enums and tables only. No existing column is touched,
-- so this migration is safe to apply to a live database and safe to roll
-- forward from any earlier state.
--
-- `mission_events` is the high-volume table here; its descending
-- (missionId, occurredAt) index is what the HUD's "last N lines" read uses.

-- CreateEnum
CREATE TYPE "MissionStatus" AS ENUM ('PLANNED', 'RUNNING', 'PAUSED', 'COMPLETED', 'ABORTED', 'FAILED');

-- CreateEnum
CREATE TYPE "MissionPhaseKey" AS ENUM ('RECON', 'SCAN', 'ANALYZE', 'EXECUTE', 'REPORT');

-- CreateEnum
CREATE TYPE "MissionPhaseStatus" AS ENUM ('PENDING', 'ACTIVE', 'DONE', 'SKIPPED');

-- CreateEnum
CREATE TYPE "MissionObjectiveStatus" AS ENUM ('QUEUED', 'RUNNING', 'DONE', 'FAILED');

-- CreateEnum
CREATE TYPE "MissionLogLevel" AS ENUM ('OK', 'RUN', 'INFO', 'WARN', 'ERROR');

-- CreateEnum
CREATE TYPE "MissionMetricKey" AS ENUM ('FOCUS_INTENSITY', 'PATH_CONFIDENCE', 'TOOL_THROUGHPUT', 'HEARTBEAT');

-- CreateEnum
CREATE TYPE "MissionSignalGroup" AS ENUM ('EXTERNAL', 'SUPPRESSION');

-- CreateEnum
CREATE TYPE "MissionSignalState" AS ENUM ('HELD', 'BLOCKED', 'WATCHING', 'FILTERED', 'THROTTLED', 'DEGRADED');

-- CreateEnum
CREATE TYPE "PathRelevance" AS ENUM ('RELEVANT', 'EXPLORING', 'PRUNED');

-- CreateTable
CREATE TABLE "missions" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "agentId" TEXT,
    "sessionId" TEXT,
    "title" TEXT NOT NULL,
    "directive" TEXT NOT NULL,
    "scope" TEXT NOT NULL DEFAULT '',
    "accent" TEXT NOT NULL DEFAULT '#22d3ee',
    "status" "MissionStatus" NOT NULL DEFAULT 'PLANNED',
    "focusLockPct" DOUBLE PRECISION NOT NULL DEFAULT 96,
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

CONSTRAINT "missions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mission_phases" (
    "id" TEXT NOT NULL,
    "missionId" TEXT NOT NULL,
    "key" "MissionPhaseKey" NOT NULL,
    "label" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "ordinal" INTEGER NOT NULL,
    "status" "MissionPhaseStatus" NOT NULL DEFAULT 'PENDING',
    "durationSec" INTEGER NOT NULL DEFAULT 60,
    "startedAt" TIMESTAMP(3),
    "endedAt" TIMESTAMP(3),

CONSTRAINT "mission_phases_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mission_objectives" (
    "id" TEXT NOT NULL,
    "missionId" TEXT NOT NULL,
    "phaseId" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "ordinal" INTEGER NOT NULL,
    "status" "MissionObjectiveStatus" NOT NULL DEFAULT 'QUEUED',
    "startedAt" TIMESTAMP(3),
    "endedAt" TIMESTAMP(3),

CONSTRAINT "mission_objectives_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mission_events" (
    "id" TEXT NOT NULL,
    "missionId" TEXT NOT NULL,
    "phaseId" TEXT,
    "level" "MissionLogLevel" NOT NULL DEFAULT 'INFO',
    "tag" TEXT NOT NULL DEFAULT 'INFO',
    "text" TEXT NOT NULL,
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

CONSTRAINT "mission_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mission_metric_samples" (
    "id" TEXT NOT NULL,
    "missionId" TEXT NOT NULL,
    "key" "MissionMetricKey" NOT NULL,
    "value" DOUBLE PRECISION NOT NULL,
    "capturedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

CONSTRAINT "mission_metric_samples_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mission_signals" (
    "id" TEXT NOT NULL,
    "missionId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "group" "MissionSignalGroup" NOT NULL,
    "state" "MissionSignalState" NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

CONSTRAINT "mission_signals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mission_path_nodes" (
    "id" TEXT NOT NULL,
    "missionId" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "relevance" "PathRelevance" NOT NULL DEFAULT 'EXPLORING',
    "x" DOUBLE PRECISION NOT NULL,
    "y" DOUBLE PRECISION NOT NULL,
    "score" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

CONSTRAINT "mission_path_nodes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mission_path_edges" (
    "id" TEXT NOT NULL,
    "missionId" TEXT NOT NULL,
    "sourceId" TEXT NOT NULL,
    "targetId" TEXT NOT NULL,
    "relevance" "PathRelevance" NOT NULL DEFAULT 'EXPLORING',

CONSTRAINT "mission_path_edges_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "missions_userId_startedAt_idx" ON "missions"("userId", "startedAt" DESC);

-- CreateIndex
CREATE INDEX "missions_userId_status_idx" ON "missions"("userId", "status");

-- CreateIndex
CREATE INDEX "mission_phases_missionId_idx" ON "mission_phases"("missionId");

-- CreateIndex
CREATE UNIQUE INDEX "mission_phases_missionId_ordinal_key" ON "mission_phases"("missionId", "ordinal");

-- CreateIndex
CREATE INDEX "mission_objectives_missionId_idx" ON "mission_objectives"("missionId");

-- CreateIndex
CREATE UNIQUE INDEX "mission_objectives_phaseId_ordinal_key" ON "mission_objectives"("phaseId", "ordinal");

-- CreateIndex
CREATE INDEX "mission_events_missionId_occurredAt_idx" ON "mission_events"("missionId", "occurredAt" DESC);

-- CreateIndex
CREATE INDEX "mission_metric_samples_missionId_key_capturedAt_idx" ON "mission_metric_samples"("missionId", "key", "capturedAt" DESC);

-- CreateIndex
CREATE INDEX "mission_signals_missionId_group_idx" ON "mission_signals"("missionId", "group");

-- CreateIndex
CREATE UNIQUE INDEX "mission_signals_missionId_key_key" ON "mission_signals"("missionId", "key");

-- CreateIndex
CREATE INDEX "mission_path_nodes_missionId_idx" ON "mission_path_nodes"("missionId");

-- CreateIndex
CREATE INDEX "mission_path_edges_missionId_idx" ON "mission_path_edges"("missionId");

-- CreateIndex
CREATE UNIQUE INDEX "mission_path_edges_sourceId_targetId_key" ON "mission_path_edges"("sourceId", "targetId");

-- AddForeignKey
ALTER TABLE "missions" ADD CONSTRAINT "missions_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "missions" ADD CONSTRAINT "missions_agentId_fkey" FOREIGN KEY ("agentId") REFERENCES "agents"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mission_phases" ADD CONSTRAINT "mission_phases_missionId_fkey" FOREIGN KEY ("missionId") REFERENCES "missions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mission_objectives" ADD CONSTRAINT "mission_objectives_missionId_fkey" FOREIGN KEY ("missionId") REFERENCES "missions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mission_objectives" ADD CONSTRAINT "mission_objectives_phaseId_fkey" FOREIGN KEY ("phaseId") REFERENCES "mission_phases"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mission_events" ADD CONSTRAINT "mission_events_missionId_fkey" FOREIGN KEY ("missionId") REFERENCES "missions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mission_events" ADD CONSTRAINT "mission_events_phaseId_fkey" FOREIGN KEY ("phaseId") REFERENCES "mission_phases"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mission_metric_samples" ADD CONSTRAINT "mission_metric_samples_missionId_fkey" FOREIGN KEY ("missionId") REFERENCES "missions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mission_signals" ADD CONSTRAINT "mission_signals_missionId_fkey" FOREIGN KEY ("missionId") REFERENCES "missions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mission_path_nodes" ADD CONSTRAINT "mission_path_nodes_missionId_fkey" FOREIGN KEY ("missionId") REFERENCES "missions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mission_path_edges" ADD CONSTRAINT "mission_path_edges_missionId_fkey" FOREIGN KEY ("missionId") REFERENCES "missions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mission_path_edges" ADD CONSTRAINT "mission_path_edges_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "mission_path_nodes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mission_path_edges" ADD CONSTRAINT "mission_path_edges_targetId_fkey" FOREIGN KEY ("targetId") REFERENCES "mission_path_nodes"("id") ON DELETE CASCADE ON UPDATE CASCADE;
