import { Inject, Injectable } from '@nestjs/common';
import {
  MISSION_METRIC_KEYS,
  type AgentIdentityDTO,
  type MissionSnapshotDTO,
} from '@mindos/shared';
import { MissionNotFoundError } from '../domain/mission.errors';
import { activePhaseIndex } from '../domain/mission-phase.machine';
import { pathConfidencePct } from '../domain/telemetry.projection';
import {
  MissionRepository,
  type MissionAggregate,
} from './ports/mission.repository.port';
import {
  MISSION_TELEMETRY,
  type MissionTelemetryPort,
} from './ports/mission-telemetry.port';
import {
  toEventDTO,
  toMetricDTOs,
  toMissionDTO,
  toPathDTO,
  toPhaseDTOs,
  toSignalDTO,
} from './mission.mapper';

/** Terminal log lines kept in a snapshot — the panel shows ~16 at a time. */
const EVENT_LIMIT = 60;
/** Samples kept per gauge, enough to fill the widest sparkline in the HUD. */
const METRIC_LIMIT = 40;
/** Window used for the efficiency figure in the identity panel. */
const EFFICIENCY_WINDOW_SEC = 300;

/**
 * The mission read model.
 *
 * This is the **only** place a `MissionSnapshotDTO` is assembled. The REST
 * controller and the WebSocket gateway both call it, mirroring how
 * `GraphService.getGraph` already serves both of the graph module's entry
 * points. Two assemblers would mean the payload a client gets on connect could
 * differ in shape from the one it gets on refetch.
 */
@Injectable()
export class MissionSnapshotService {
  constructor(
    private readonly repo: MissionRepository,
    @Inject(MISSION_TELEMETRY)
    private readonly telemetry: MissionTelemetryPort,
  ) {}

  /** Throws when the mission does not exist or belongs to someone else. */
  async get(userId: string, missionId: string): Promise<MissionSnapshotDTO> {
    const aggregate = await this.repo.loadAggregate(userId, missionId, {
      eventLimit: EVENT_LIMIT,
      metricLimit: METRIC_LIMIT,
    });
    if (!aggregate) throw new MissionNotFoundError(missionId);
    return this.assemble(aggregate);
  }

  /**
   * The mission the HUD should open on: the running one, else the most recent.
   * Returns null rather than throwing — an account with no missions yet is a
   * normal empty state, not an error.
   */
  async getLatest(userId: string): Promise<MissionSnapshotDTO | null> {
    const latest = await this.repo.findLatest(userId);
    if (!latest) return null;
    return this.get(userId, latest.id);
  }

  private async assemble(
    aggregate: MissionAggregate,
  ): Promise<MissionSnapshotDTO> {
    const now = new Date();
    const { mission, phases, objectives } = aggregate;

    const phaseDTOs = toPhaseDTOs(phases, objectives, now);

    return {
      mission: toMissionDTO(mission),
      identity: await this.identity(aggregate),
      phases: phaseDTOs,
      activePhaseIndex: activePhaseIndex(phases.sort((a, b) => a.ordinal - b.ordinal)),
      metrics: toMetricDTOs(aggregate.metrics, MISSION_METRIC_KEYS),
      signals: aggregate.signals.map(toSignalDTO),
      // Repository returns newest-first (that is what the index serves); the
      // log panel renders oldest at the top, so flip once here.
      events: [...aggregate.events].reverse().map(toEventDTO),
      path: toPathDTO(aggregate.pathNodes, aggregate.pathEdges),
      uptimeSec: Math.max(
        0,
        Math.floor((now.getTime() - mission.startedAt.getTime()) / 1000),
      ),
    };
  }

  /**
   * The left-rail identity block.
   *
   * Every value is read from the agent configuration or projected from real
   * activity — nothing here is a fixed string pretending to be telemetry.
   * Efficiency is the tool success rate over a recent window, which is what the
   * number is actually claiming to mean.
   */
  private async identity(
    aggregate: MissionAggregate,
  ): Promise<AgentIdentityDTO> {
    const { mission, objectives } = aggregate;
    const [activity, agent] = await Promise.all([
      this.telemetry.sample(mission.userId, EFFICIENCY_WINDOW_SEC),
      // A mission started before the user's first conversation has no agent
      // bound, because the agent row is created when the agent socket first
      // connects. Falling back to the default keeps the panel reporting the
      // model that will actually answer, instead of "unassigned" forever.
      aggregate.agent ?? this.repo.findDefaultAgent(mission.userId),
    ]);

    const done = objectives.filter((o) => o.status === 'DONE').length;
    const confidence = pathConfidencePct(
      done,
      objectives.length,
      activity.toolOkRate,
    );

    return {
      callsign: agent?.name ?? 'MINDOS',
      specs: [
        { key: 'Model', value: agent?.model ?? 'unassigned' },
        { key: 'Mode', value: agent ? titleCase(agent.kind) : 'Autonomous' },
        { key: 'Focus', value: 'Single Objective' },
        {
          key: 'Efficiency',
          value: `${(activity.toolOkRate * 100).toFixed(1)}%`,
        },
        { key: 'Confidence', value: `${confidence}%` },
      ],
    };
  }
}

function titleCase(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1).toLowerCase();
}
