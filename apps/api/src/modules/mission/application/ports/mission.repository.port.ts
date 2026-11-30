import type {
  MissionLogLevel,
  MissionMetricKey,
  MissionObjectiveStatus,
  MissionPhaseKey,
  MissionPhaseStatus,
  MissionSignalGroup,
  MissionSignalState,
  MissionStatus,
  PathRelevance,
} from '@mindos/shared';
import type { AdvancePlan } from '../../domain/mission-phase.machine';

// ── Records ──────────────────────────────────────────────────────────────────
// Persistence-shaped, with real `Date`s. DTO serialization happens once, in
// MissionSnapshotService — repositories never speak ISO strings.

export interface MissionRecord {
  id: string;
  userId: string;
  agentId: string | null;
  sessionId: string | null;
  title: string;
  directive: string;
  scope: string;
  accent: string;
  status: MissionStatus;
  focusLockPct: number;
  startedAt: Date;
  endedAt: Date | null;
  updatedAt: Date;
}

export interface MissionPhaseRecord {
  id: string;
  missionId: string;
  key: MissionPhaseKey;
  label: string;
  title: string;
  ordinal: number;
  status: MissionPhaseStatus;
  durationSec: number;
  startedAt: Date | null;
  endedAt: Date | null;
}

export interface MissionObjectiveRecord {
  id: string;
  missionId: string;
  phaseId: string;
  label: string;
  ordinal: number;
  status: MissionObjectiveStatus;
  startedAt: Date | null;
  endedAt: Date | null;
}

export interface MissionEventRecord {
  id: string;
  missionId: string;
  phaseId: string | null;
  level: MissionLogLevel;
  tag: string;
  text: string;
  occurredAt: Date;
}

export interface MissionMetricRecord {
  key: MissionMetricKey;
  value: number;
  capturedAt: Date;
}

export interface MissionSignalRecord {
  id: string;
  key: string;
  label: string;
  group: MissionSignalGroup;
  state: MissionSignalState;
  updatedAt: Date;
}

export interface MissionPathNodeRecord {
  id: string;
  label: string;
  relevance: PathRelevance;
  x: number;
  y: number;
  score: number;
}

export interface MissionPathEdgeRecord {
  id: string;
  sourceId: string;
  targetId: string;
  relevance: PathRelevance;
}

/** The bits of the driving agent the HUD's identity panel reports. */
export interface MissionAgentRecord {
  name: string;
  model: string;
  kind: string;
  maxIterations: number;
}

/** Everything one mission owns, loaded in a single round trip. */
export interface MissionAggregate {
  mission: MissionRecord;
  /** Null when the mission is not bound to a configured agent. */
  agent: MissionAgentRecord | null;
  phases: MissionPhaseRecord[];
  objectives: MissionObjectiveRecord[];
  signals: MissionSignalRecord[];
  events: MissionEventRecord[];
  metrics: MissionMetricRecord[];
  pathNodes: MissionPathNodeRecord[];
  pathEdges: MissionPathEdgeRecord[];
}

// ── Write params ─────────────────────────────────────────────────────────────

export interface CreateMissionParams {
  userId: string;
  agentId: string | null;
  sessionId: string | null;
  title: string;
  directive: string;
  scope: string;
  accent: string;
  phases: {
    key: MissionPhaseKey;
    label: string;
    title: string;
    durationSec: number;
    objectives: string[];
  }[];
  signals: {
    key: string;
    label: string;
    group: MissionSignalGroup;
    state: MissionSignalState;
  }[];
}

export type UpdateMissionParams = Partial<
  Pick<
    MissionRecord,
    'title' | 'directive' | 'scope' | 'accent' | 'status' | 'endedAt'
  >
>;

export interface AppendEventParams {
  missionId: string;
  phaseId: string | null;
  level: MissionLogLevel;
  tag: string;
  text: string;
}

/**
 * Persistence port for the Mission aggregate.
 *
 * Deliberately one port rather than one per table: phases, objectives, events
 * and metrics have no life outside a mission, and advancing the pipeline has to
 * touch several of them atomically. Splitting them would push transaction
 * management up into the service, which is where consistency bugs live.
 */
export abstract class MissionRepository {
  abstract create(params: CreateMissionParams): Promise<MissionRecord>;

  abstract list(userId: string): Promise<MissionRecord[]>;

  abstract findById(userId: string, id: string): Promise<MissionRecord | null>;

  /** Most recently started RUNNING mission, else the most recent of any status. */
  abstract findLatest(userId: string): Promise<MissionRecord | null>;

  abstract update(id: string, params: UpdateMissionParams): Promise<MissionRecord>;

  abstract delete(userId: string, id: string): Promise<void>;

  /**
   * Load a whole mission for the read model.
   * `eventLimit` caps the terminal log — `mission_events` grows without bound.
   * `metricLimit` caps the trailing window kept per gauge key.
   */
  abstract loadAggregate(
    userId: string,
    id: string,
    limits: { eventLimit: number; metricLimit: number },
  ): Promise<MissionAggregate | null>;

  abstract loadPhases(missionId: string): Promise<MissionPhaseRecord[]>;

  abstract loadObjectives(missionId: string): Promise<MissionObjectiveRecord[]>;

  /** Apply a pipeline transition from the state machine in one transaction. */
  abstract applyAdvance(missionId: string, plan: AdvancePlan): Promise<void>;

  abstract setObjectiveStatus(
    missionId: string,
    objectiveId: string,
    status: MissionObjectiveStatus,
    at: Date,
  ): Promise<MissionObjectiveRecord | null>;

  abstract appendEvent(params: AppendEventParams): Promise<MissionEventRecord>;

  abstract recordMetric(
    missionId: string,
    key: MissionMetricKey,
    value: number,
  ): Promise<MissionMetricRecord>;

  abstract upsertSignal(
    missionId: string,
    signal: {
      key: string;
      label: string;
      group: MissionSignalGroup;
      state: MissionSignalState;
    },
  ): Promise<MissionSignalRecord>;

  /** Replace the whole solution-path search space for a mission. */
  abstract replacePath(
    missionId: string,
    nodes: { label: string; relevance: PathRelevance; x: number; y: number; score: number }[],
    edges: { sourceIndex: number; targetIndex: number; relevance: PathRelevance }[],
  ): Promise<void>;

  /** Ids of missions currently RUNNING, for the telemetry sampler. */
  abstract listRunning(): Promise<{ id: string; userId: string }[]>;

  /**
   * The user's default assistant, or null when they have none yet.
   *
   * Serves two callers. `MissionService.create` binds a new mission to it, so
   * the HUD reports the model actually doing the work instead of "unassigned".
   * `MissionSnapshotService` falls back to it when an existing mission has no
   * agent — a mission started before the user's first conversation predates the
   * agent row, and should not keep reporting "unassigned" forever once one
   * exists.
   *
   * Read here rather than through the agent module's port: this is a lookup,
   * not a lifecycle operation, and depending on that port would couple the
   * mission vertical to the agent runtime's session machinery.
   */
  abstract findDefaultAgent(
    userId: string,
  ): Promise<(MissionAgentRecord & { id: string }) | null>;
}
