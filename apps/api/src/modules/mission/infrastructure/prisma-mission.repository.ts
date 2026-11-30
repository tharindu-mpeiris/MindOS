import { Injectable } from '@nestjs/common';
import type {
  MissionMetricKey,
  MissionObjectiveStatus,
  MissionSignalGroup,
  MissionSignalState,
  PathRelevance,
} from '@mindos/shared';
import { PrismaService } from '../../../core/prisma/prisma.service';
import type { AdvancePlan } from '../../mission/domain/mission-phase.machine';
import {
  MissionRepository,
  type AppendEventParams,
  type CreateMissionParams,
  type MissionAggregate,
  type MissionAgentRecord,
  type MissionEventRecord,
  type MissionMetricRecord,
  type MissionObjectiveRecord,
  type MissionPhaseRecord,
  type MissionRecord,
  type MissionSignalRecord,
  type UpdateMissionParams,
} from '../application/ports/mission.repository.port';

/**
 * Prisma-backed implementation of the Mission aggregate port.
 *
 * Two things are worth knowing when reading this:
 *
 *  - Ownership is always enforced in the `where` clause (`{ id, userId }`),
 *    never by fetching and then comparing. A missing row and someone else's row
 *    are indistinguishable to the caller, which is the correct behaviour.
 *  - Multi-row transitions run inside `$transaction`, so the HUD can never
 *    observe a pipeline with two ACTIVE phases or none at all.
 */
@Injectable()
export class PrismaMissionRepository extends MissionRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async create(params: CreateMissionParams): Promise<MissionRecord> {
    const row = await this.prisma.mission.create({
      data: {
        userId: params.userId,
        agentId: params.agentId,
        sessionId: params.sessionId,
        title: params.title,
        directive: params.directive,
        scope: params.scope,
        accent: params.accent,
        phases: {
          create: params.phases.map((phase, ordinal) => ({
            key: phase.key,
            label: phase.label,
            title: phase.title,
            ordinal,
            durationSec: phase.durationSec,
          })),
        },
        signals: {
          create: params.signals.map((signal) => ({
            key: signal.key,
            label: signal.label,
            group: signal.group,
            state: signal.state,
          })),
        },
      },
      include: { phases: { orderBy: { ordinal: 'asc' } } },
    });

    // Objectives carry both missionId and phaseId, so they are written after
    // the phases exist rather than in the same nested create.
    await this.prisma.missionObjective.createMany({
      data: row.phases.flatMap((phase) =>
        (params.phases[phase.ordinal]?.objectives ?? []).map((label, ordinal) => ({
          missionId: row.id,
          phaseId: phase.id,
          label,
          ordinal,
        })),
      ),
    });

    return toMission(row);
  }

  async list(userId: string): Promise<MissionRecord[]> {
    const rows = await this.prisma.mission.findMany({
      where: { userId },
      orderBy: { startedAt: 'desc' },
    });
    return rows.map(toMission);
  }

  async findById(userId: string, id: string): Promise<MissionRecord | null> {
    const row = await this.prisma.mission.findFirst({ where: { id, userId } });
    return row ? toMission(row) : null;
  }

  async findLatest(userId: string): Promise<MissionRecord | null> {
    // A running mission always wins over a newer finished one — the HUD should
    // open on live work, not on the last thing that happened to be created.
    const running = await this.prisma.mission.findFirst({
      where: { userId, status: 'RUNNING' },
      orderBy: { startedAt: 'desc' },
    });
    if (running) return toMission(running);

    const latest = await this.prisma.mission.findFirst({
      where: { userId },
      orderBy: { startedAt: 'desc' },
    });
    return latest ? toMission(latest) : null;
  }

  async update(id: string, params: UpdateMissionParams): Promise<MissionRecord> {
    const row = await this.prisma.mission.update({
      where: { id },
      data: {
        ...(params.title !== undefined && { title: params.title }),
        ...(params.directive !== undefined && { directive: params.directive }),
        ...(params.scope !== undefined && { scope: params.scope }),
        ...(params.accent !== undefined && { accent: params.accent }),
        ...(params.status !== undefined && { status: params.status }),
        ...(params.endedAt !== undefined && { endedAt: params.endedAt }),
      },
    });
    return toMission(row);
  }

  async delete(userId: string, id: string): Promise<void> {
    await this.prisma.mission.deleteMany({ where: { id, userId } });
  }

  async loadAggregate(
    userId: string,
    id: string,
    limits: { eventLimit: number; metricLimit: number },
  ): Promise<MissionAggregate | null> {
    const row = await this.prisma.mission.findFirst({
      where: { id, userId },
      include: {
        agent: {
          select: { name: true, model: true, kind: true, maxIterations: true },
        },
        phases: { orderBy: { ordinal: 'asc' } },
        objectives: { orderBy: { ordinal: 'asc' } },
        signals: { orderBy: { key: 'asc' } },
        pathNodes: { orderBy: { createdAt: 'asc' } },
        pathEdges: true,
        // Newest-first is what the descending index serves; the read model
        // flips it once for display.
        events: {
          orderBy: { occurredAt: 'desc' },
          take: Math.max(0, limits.eventLimit),
        },
        metrics: {
          orderBy: { capturedAt: 'desc' },
          // Four gauge keys share this window, so the take is per-mission
          // rather than per-key — a plain multiplier keeps it one query.
          take: Math.max(0, limits.metricLimit * 4),
        },
      },
    });
    if (!row) return null;

    return {
      mission: toMission(row),
      agent: row.agent
        ? {
            name: row.agent.name,
            model: row.agent.model,
            kind: row.agent.kind,
            maxIterations: row.agent.maxIterations,
          }
        : null,
      phases: row.phases.map(toPhase),
      objectives: row.objectives.map(toObjective),
      signals: row.signals.map(toSignal),
      events: row.events.map(toEvent),
      metrics: row.metrics.map((m) => ({
        key: m.key as MissionMetricKey,
        value: m.value,
        capturedAt: m.capturedAt,
      })),
      pathNodes: row.pathNodes.map((n) => ({
        id: n.id,
        label: n.label,
        relevance: n.relevance as PathRelevance,
        x: n.x,
        y: n.y,
        score: n.score,
      })),
      pathEdges: row.pathEdges.map((e) => ({
        id: e.id,
        sourceId: e.sourceId,
        targetId: e.targetId,
        relevance: e.relevance as PathRelevance,
      })),
    };
  }

  async loadPhases(missionId: string): Promise<MissionPhaseRecord[]> {
    const rows = await this.prisma.missionPhase.findMany({
      where: { missionId },
      orderBy: { ordinal: 'asc' },
    });
    return rows.map(toPhase);
  }

  async loadObjectives(missionId: string): Promise<MissionObjectiveRecord[]> {
    const rows = await this.prisma.missionObjective.findMany({
      where: { missionId },
      orderBy: { ordinal: 'asc' },
    });
    return rows.map(toObjective);
  }

  async applyAdvance(missionId: string, plan: AdvancePlan): Promise<void> {
    if (plan.phases.length === 0 && plan.objectives.length === 0) return;

    await this.prisma.$transaction([
      ...plan.phases.map((transition) =>
        this.prisma.missionPhase.updateMany({
          // Scoped by missionId as well as id: a plan is only ever valid for
          // the mission it was computed from.
          where: { id: transition.phaseId, missionId },
          data: {
            status: transition.status,
            ...(transition.startedAt && { startedAt: transition.startedAt }),
            ...(transition.endedAt && { endedAt: transition.endedAt }),
          },
        }),
      ),
      ...plan.objectives.map((transition) =>
        this.prisma.missionObjective.updateMany({
          where: { id: transition.objectiveId, missionId },
          data: { status: transition.status, endedAt: transition.endedAt },
        }),
      ),
    ]);
  }

  async setObjectiveStatus(
    missionId: string,
    objectiveId: string,
    status: MissionObjectiveStatus,
    at: Date,
  ): Promise<MissionObjectiveRecord | null> {
    const terminal = status === 'DONE' || status === 'FAILED';
    const { count } = await this.prisma.missionObjective.updateMany({
      where: { id: objectiveId, missionId },
      data: {
        status,
        ...(status === 'RUNNING' ? { startedAt: at, endedAt: null } : {}),
        ...(terminal ? { endedAt: at } : {}),
      },
    });
    if (count === 0) return null;

    const row = await this.prisma.missionObjective.findUnique({
      where: { id: objectiveId },
    });
    return row ? toObjective(row) : null;
  }

  async appendEvent(params: AppendEventParams): Promise<MissionEventRecord> {
    const row = await this.prisma.missionEvent.create({
      data: {
        missionId: params.missionId,
        phaseId: params.phaseId,
        level: params.level,
        tag: params.tag,
        text: params.text,
      },
    });
    return toEvent(row);
  }

  async recordMetric(
    missionId: string,
    key: MissionMetricKey,
    value: number,
  ): Promise<MissionMetricRecord> {
    const row = await this.prisma.missionMetricSample.create({
      data: { missionId, key, value },
    });
    return { key: row.key as MissionMetricKey, value: row.value, capturedAt: row.capturedAt };
  }

  async upsertSignal(
    missionId: string,
    signal: {
      key: string;
      label: string;
      group: MissionSignalGroup;
      state: MissionSignalState;
    },
  ): Promise<MissionSignalRecord> {
    const row = await this.prisma.missionSignal.upsert({
      where: { missionId_key: { missionId, key: signal.key } },
      create: {
        missionId,
        key: signal.key,
        label: signal.label,
        group: signal.group,
        state: signal.state,
      },
      update: { label: signal.label, group: signal.group, state: signal.state },
    });
    return toSignal(row);
  }

  async replacePath(
    missionId: string,
    nodes: {
      label: string;
      relevance: PathRelevance;
      x: number;
      y: number;
      score: number;
    }[],
    edges: {
      sourceIndex: number;
      targetIndex: number;
      relevance: PathRelevance;
    }[],
  ): Promise<void> {
    // Whole-graph replace inside one transaction: the panel must never render a
    // half-rebuilt search space. Edges cascade from the node delete.
    await this.prisma.$transaction(async (tx) => {
      await tx.missionPathNode.deleteMany({ where: { missionId } });
      if (nodes.length === 0) return;

      // createMany cannot return ids, and the edges reference nodes positionally,
      // so ids are generated up front and used on both sides.
      const ids = nodes.map(() => crypto.randomUUID());
      await tx.missionPathNode.createMany({
        data: nodes.map((node, i) => ({
          id: ids[i],
          missionId,
          label: node.label,
          relevance: node.relevance,
          x: node.x,
          y: node.y,
          score: node.score,
        })),
      });

      // Resolve indices to ids up front: an edge referencing a node that is not
      // in this batch is dropped rather than failing the whole rebuild.
      const data = edges.flatMap((edge) => {
        const sourceId = ids[edge.sourceIndex];
        const targetId = ids[edge.targetIndex];
        if (!sourceId || !targetId || sourceId === targetId) return [];
        return [{ missionId, sourceId, targetId, relevance: edge.relevance }];
      });
      if (data.length === 0) return;

      await tx.missionPathEdge.createMany({ data, skipDuplicates: true });
    });
  }

  async listRunning(): Promise<{ id: string; userId: string }[]> {
    return this.prisma.mission.findMany({
      where: { status: 'RUNNING' },
      select: { id: true, userId: true },
    });
  }

  async findDefaultAgent(
    userId: string,
  ): Promise<(MissionAgentRecord & { id: string }) | null> {
    // Same selection the agent runtime's `ensureDefaultAgent` uses — oldest
    // active assistant — so a mission binds to the agent that will actually
    // answer when the user talks, not to some other one they configured.
    return this.prisma.agent.findFirst({
      where: { userId, kind: 'ASSISTANT', isActive: true },
      orderBy: { createdAt: 'asc' },
      select: {
        id: true,
        name: true,
        model: true,
        kind: true,
        maxIterations: true,
      },
    });
  }
}

// ── Row → record ─────────────────────────────────────────────────────────────
// Prisma's generated enums are structurally identical to the shared ones; the
// casts assert that rather than duplicating the unions.

type MissionRow = {
  id: string;
  userId: string;
  agentId: string | null;
  sessionId: string | null;
  title: string;
  directive: string;
  scope: string;
  accent: string;
  status: string;
  focusLockPct: number;
  startedAt: Date;
  endedAt: Date | null;
  updatedAt: Date;
};

function toMission(row: MissionRow): MissionRecord {
  return {
    id: row.id,
    userId: row.userId,
    agentId: row.agentId,
    sessionId: row.sessionId,
    title: row.title,
    directive: row.directive,
    scope: row.scope,
    accent: row.accent,
    status: row.status as MissionRecord['status'],
    focusLockPct: row.focusLockPct,
    startedAt: row.startedAt,
    endedAt: row.endedAt,
    updatedAt: row.updatedAt,
  };
}

function toPhase(row: {
  id: string;
  missionId: string;
  key: string;
  label: string;
  title: string;
  ordinal: number;
  status: string;
  durationSec: number;
  startedAt: Date | null;
  endedAt: Date | null;
}): MissionPhaseRecord {
  return {
    id: row.id,
    missionId: row.missionId,
    key: row.key as MissionPhaseRecord['key'],
    label: row.label,
    title: row.title,
    ordinal: row.ordinal,
    status: row.status as MissionPhaseRecord['status'],
    durationSec: row.durationSec,
    startedAt: row.startedAt,
    endedAt: row.endedAt,
  };
}

function toObjective(row: {
  id: string;
  missionId: string;
  phaseId: string;
  label: string;
  ordinal: number;
  status: string;
  startedAt: Date | null;
  endedAt: Date | null;
}): MissionObjectiveRecord {
  return {
    id: row.id,
    missionId: row.missionId,
    phaseId: row.phaseId,
    label: row.label,
    ordinal: row.ordinal,
    status: row.status as MissionObjectiveStatus,
    startedAt: row.startedAt,
    endedAt: row.endedAt,
  };
}

function toEvent(row: {
  id: string;
  missionId: string;
  phaseId: string | null;
  level: string;
  tag: string;
  text: string;
  occurredAt: Date;
}): MissionEventRecord {
  return {
    id: row.id,
    missionId: row.missionId,
    phaseId: row.phaseId,
    level: row.level as MissionEventRecord['level'],
    tag: row.tag,
    text: row.text,
    occurredAt: row.occurredAt,
  };
}

function toSignal(row: {
  id: string;
  key: string;
  label: string;
  group: string;
  state: string;
  updatedAt: Date;
}): MissionSignalRecord {
  return {
    id: row.id,
    key: row.key,
    label: row.label,
    group: row.group as MissionSignalGroup,
    state: row.state as MissionSignalState,
    updatedAt: row.updatedAt,
  };
}
